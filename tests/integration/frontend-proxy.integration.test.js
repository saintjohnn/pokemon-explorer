import request from "supertest"
import app from "../../frontend/app.js"

describe("frontend API proxy", () => {
	it("should expose a health check endpoint", async () => {
		// Arrange

		// Act
		const response = await request(app).get("/health")

		// Assert
		expect(response.statusCode).toBe(200)
		expect(response.body).toStrictEqual({ status: "ok" })
	})

	afterEach(() => {
		vi.unstubAllGlobals()
		vi.restoreAllMocks()
	})

	it("renders the initial page summary with visible and matching Pokémon counts", async () => {
		const backendResponse = {
			count: 62,
			results: Array.from({ length: 50 }, (_, index) => ({
				id: index + 1,
				name: `pokemon-${index + 1}`,
				image: null,
				types: ["normal"],
			})),
		}
		vi.stubGlobal(
			"fetch",
			vi.fn().mockResolvedValue(
				new Response(JSON.stringify(backendResponse), {
					status: 200,
					headers: { "Content-Type": "application/json" },
				}),
			),
		)

		const response = await request(app).get("/")

		expect(response.statusCode).toBe(200)
		expect(response.text).toContain("Showing 50 on this page · 62 matching Pokémon total")
	})

	it("should forward a normalized search request to the backend", async () => {
		// Arrange
		const backendResponse = { count: 1, results: [{ id: 25, name: "pikachu" }] }
		const fetchMock = vi.fn().mockResolvedValue(
			new Response(JSON.stringify(backendResponse), {
				status: 200,
				headers: { "Content-Type": "application/json" },
			}),
		)
		vi.stubGlobal("fetch", fetchMock)

		// Act
		const response = await request(app)
			.get("/api/pokemons/search")
			.query({ q: "  pikachu  ", limit: "2", offset: "4" })

		// Assert
		expect(response.statusCode).toBe(200)
		expect(response.body).toStrictEqual(backendResponse)
		expect(fetchMock).toHaveBeenCalledOnce()
		const requestedUrl = new URL(fetchMock.mock.calls[0][0])
		expect(requestedUrl.pathname).toBe("/pokemons/search")
		expect(Object.fromEntries(requestedUrl.searchParams)).toStrictEqual({
			q: "pikachu",
			limit: "2",
			offset: "4",
		})
	})

	it("should reject invalid pagination values without calling the backend", async () => {
		// Arrange
		const fetchMock = vi.fn()
		vi.stubGlobal("fetch", fetchMock)

		// Act
		const response = await request(app)
			.get("/api/pokemons/search")
			.query({ q: "pikachu", limit: "-1", offset: "1.5" })

		// Assert
		expect(response.statusCode).toBe(400)
		expect(response.body).toStrictEqual({ message: "Invalid pagination parameters" })
		expect(fetchMock).not.toHaveBeenCalled()
	})

	it("should reject an empty query without calling the backend", async () => {
		// Arrange
		const fetchMock = vi.fn()
		vi.stubGlobal("fetch", fetchMock)

		// Act
		const response = await request(app).get("/api/pokemons/search").query({ q: "   " })

		// Assert
		expect(response.statusCode).toBe(400)
		expect(fetchMock).not.toHaveBeenCalled()
	})

	it("should preserve the backend response status and body", async () => {
		// Arrange
		const backendError = { message: "Invalid search query" }
		const fetchMock = vi.fn().mockResolvedValue(
			new Response(JSON.stringify(backendError), {
				status: 400,
				headers: { "Content-Type": "application/json" },
			}),
		)
		vi.stubGlobal("fetch", fetchMock)

		// Act
		const response = await request(app).get("/api/pokemons/search").query({ q: "pikachu" })

		// Assert
		expect(response.statusCode).toBe(400)
		expect(response.body).toStrictEqual(backendError)
	})
	it.each([
		["limit", "151"],
		["limit", "0"],
		["offset", "-1"],
		["offset", "1000001"],
	])("should reject %s=%s with HTTP 400", async (field, value) => {
		const fetchMock = vi.fn()
		vi.stubGlobal("fetch", fetchMock)

		const response = await request(app)
			.get("/api/pokemons")
			.query({ [field]: value })

		expect(response.statusCode).toBe(400)
		expect(response.body).toStrictEqual({
			message: "Invalid pagination parameters",
		})
		expect(fetchMock).not.toHaveBeenCalled()
	})

	it("should accept limit=150 and forward it unchanged", async () => {
		const backendResponse = { count: 150, results: [] }
		const fetchMock = vi.fn().mockResolvedValue(
			new Response(JSON.stringify(backendResponse), {
				status: 200,
				headers: { "Content-Type": "application/json" },
			}),
		)
		vi.stubGlobal("fetch", fetchMock)

		const response = await request(app).get("/api/pokemons?limit=150&offset=0")

		expect(response.statusCode).toBe(200)
		expect(response.body).toStrictEqual(backendResponse)
		expect(new URL(fetchMock.mock.calls[0][0]).searchParams.get("limit")).toBe("150")
	})

	it("should reject repeated query parameters instead of coercing them", async () => {
		const fetchMock = vi.fn()
		vi.stubGlobal("fetch", fetchMock)

		const response = await request(app).get("/api/pokemons?limit=50&limit=150")

		expect(response.statusCode).toBe(400)
		expect(fetchMock).not.toHaveBeenCalled()
	})

	it("should reject a search query longer than 100 characters", async () => {
		const fetchMock = vi.fn()
		vi.stubGlobal("fetch", fetchMock)

		const response = await request(app)
			.get("/api/pokemons/search")
			.query({ q: "a".repeat(101) })

		expect(response.statusCode).toBe(400)
		expect(fetchMock).not.toHaveBeenCalled()
	})

	it("should map a backend timeout to HTTP 504 JSON", async () => {
		vi.stubGlobal(
			"fetch",
			vi.fn().mockRejectedValue(new DOMException("The request timed out", "TimeoutError")),
		)

		const response = await request(app).get("/api/pokemons")

		expect(response.statusCode).toBe(504)
		expect(response.headers["content-type"]).toMatch(/application\/json/)
		expect(response.body).toStrictEqual({ message: "Backend request timed out" })
	})

	it("should map a backend connection failure to HTTP 502 JSON", async () => {
		vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError("fetch failed")))

		const response = await request(app).get("/api/pokemons")

		expect(response.statusCode).toBe(502)
		expect(response.headers["content-type"]).toMatch(/application\/json/)
		expect(response.body).toStrictEqual({ message: "Unable to process request" })
	})

	it("should reject a non-JSON backend response with HTTP 502 JSON", async () => {
		vi.stubGlobal(
			"fetch",
			vi.fn().mockResolvedValue(
				new Response("The deployment is unavailable", {
					status: 200,
					headers: { "Content-Type": "text/plain" },
				}),
			),
		)

		const response = await request(app).get("/api/pokemons")

		expect(response.statusCode).toBe(502)
		expect(response.headers["content-type"]).toMatch(/application\/json/)
		expect(response.body).toStrictEqual({ message: "Unable to process request" })
	})

	it("should proxy the complete PokéAPI type list", async () => {
		const backendResponse = {
			count: 2,
			results: [{ name: "fire" }, { name: "water" }],
		}
		const fetchMock = vi.fn().mockResolvedValue(
			new Response(JSON.stringify(backendResponse), {
				status: 200,
				headers: { "Content-Type": "application/json" },
			}),
		)
		vi.stubGlobal("fetch", fetchMock)

		const response = await request(app).get("/api/types")

		expect(response.statusCode).toBe(200)
		expect(response.body).toStrictEqual(backendResponse)
		expect(new URL(fetchMock.mock.calls[0][0]).pathname).toBe("/pokemons/types")
	})

	it("should proxy a type filter with query and pagination", async () => {
		const backendResponse = { count: 1, results: [{ id: 2, name: "ivysaur" }] }
		const fetchMock = vi.fn().mockResolvedValue(
			new Response(JSON.stringify(backendResponse), {
				status: 200,
				headers: { "Content-Type": "application/json" },
			}),
		)
		vi.stubGlobal("fetch", fetchMock)

		const response = await request(app)
			.get("/api/pokemons/type/grass")
			.query({ q: "ivy", limit: "10", offset: "20" })

		expect(response.statusCode).toBe(200)
		expect(response.body).toStrictEqual(backendResponse)

		const requestedUrl = new URL(fetchMock.mock.calls[0][0])
		expect(requestedUrl.pathname).toBe("/pokemons/type/grass")
		expect(Object.fromEntries(requestedUrl.searchParams)).toStrictEqual({
			limit: "10",
			offset: "20",
			q: "ivy",
		})
	})

	it.each([
		["not%2Fa-type", {}],
		["grass", { limit: "0" }],
		["grass", { q: "x".repeat(101) }],
		["grass", { q: ["ivy", "saur"] }],
	])("should reject invalid type filter parameters for %s", async (type, query) => {
		const fetchMock = vi.fn()
		vi.stubGlobal("fetch", fetchMock)

		const response = await request(app).get(`/api/pokemons/type/${type}`).query(query)

		expect(response.statusCode).toBe(400)
		expect(fetchMock).not.toHaveBeenCalled()
	})
})
