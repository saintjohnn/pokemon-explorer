import request from "supertest"
import app from "../../../backend/app.js"
import { clearPokemonCache } from "../../../backend/src/cache/pokemon.cache.js"
import pokemonListCache from "../../../backend/src/cache/pokemon-list.cache.js"
import pokeApi from "../../../backend/src/clients/pokeapi.client.js"
import makePokemon from "../../factories/pokemon.factory.js"
import makePokemonCard from "../../factories/pokemon-card.factory.js"

vi.mock("../../../backend/src/clients/pokeapi.client.js", () => ({
	default: vi.fn(),
}))

const typeListEndpoint = "type?limit=100&offset=0"
const typeList = {
	count: 3,
	results: [
		{ name: "grass", url: "https://pokeapi.co/api/v2/type/grass/" },
		{ name: "fire", url: "https://pokeapi.co/api/v2/type/fire/" },
		{ name: "water", url: "https://pokeapi.co/api/v2/type/water/" },
	],
}
const grassPokemon = {
	pokemon: [
		{ pokemon: { name: "bulbasaur", url: "https://pokeapi.co/api/v2/pokemon/1/" } },
		{ pokemon: { name: "ivysaur", url: "https://pokeapi.co/api/v2/pokemon/2/" } },
		{ pokemon: { name: "venusaur", url: "https://pokeapi.co/api/v2/pokemon/3/" } },
	],
}

describe("Pokémon type filtering", () => {
	beforeEach(() => {
		vi.resetAllMocks()
		clearPokemonCache()
		pokemonListCache.flushAll()
	})

	afterEach(() => {
		vi.restoreAllMocks()
	})

	it("returns the available type names from PokéAPI", async () => {
		pokeApi.mockResolvedValueOnce(typeList)

		const response = await request(app).get("/pokemons/types")

		expect(response.statusCode).toBe(200)
		expect(response.body).toStrictEqual({
			count: 3,
			results: [{ name: "grass" }, { name: "fire" }, { name: "water" }],
		})
		expect(pokeApi).toHaveBeenCalledExactlyOnceWith(typeListEndpoint)
	})

	it("caches the available types for subsequent requests", async () => {
		pokeApi.mockResolvedValueOnce(typeList)

		const firstResponse = await request(app).get("/pokemons/types")
		const secondResponse = await request(app).get("/pokemons/types")

		expect(firstResponse.body).toStrictEqual(secondResponse.body)
		expect(pokeApi).toHaveBeenCalledExactlyOnceWith(typeListEndpoint)
	})

	it("filters by type and returns the matching total count", async () => {
		pokeApi
			.mockResolvedValueOnce(typeList)
			.mockResolvedValueOnce(grassPokemon)
			.mockResolvedValueOnce(makePokemon({ id: 1 }))
			.mockResolvedValueOnce(makePokemon({ id: 2, name: "ivysaur" }))
			.mockResolvedValueOnce(makePokemon({ id: 3, name: "venusaur" }))

		const response = await request(app).get("/pokemons/type/grass")

		expect(response.statusCode).toBe(200)
		expect(response.body).toStrictEqual({
			count: 3,
			results: [
				makePokemonCard(),
				makePokemonCard({ id: 2, name: "ivysaur" }),
				makePokemonCard({ id: 3, name: "venusaur" }),
			],
		})
		expect(pokeApi).toHaveBeenNthCalledWith(1, typeListEndpoint)
		expect(pokeApi).toHaveBeenNthCalledWith(2, "type/grass")
	})

	it("combines the type filter with a case-insensitive name search", async () => {
		pokeApi
			.mockResolvedValueOnce(typeList)
			.mockResolvedValueOnce(grassPokemon)
			.mockResolvedValueOnce(makePokemon({ id: 2, name: "ivysaur" }))

		const response = await request(app)
			.get("/pokemons/type/grass")
			.query({ q: "IVY", limit: "10", offset: "0" })

		expect(response.statusCode).toBe(200)
		expect(response.body).toStrictEqual({
			count: 1,
			results: [makePokemonCard({ id: 2, name: "ivysaur" })],
		})
		expect(pokeApi).toHaveBeenCalledTimes(3)
	})

	it("paginates the filtered Pokémon without fetching cards outside the requested page", async () => {
		pokeApi
			.mockResolvedValueOnce(typeList)
			.mockResolvedValueOnce(grassPokemon)
			.mockResolvedValueOnce(makePokemon({ id: 3, name: "venusaur" }))

		const response = await request(app)
			.get("/pokemons/type/grass")
			.query({ limit: "2", offset: "2" })

		expect(response.statusCode).toBe(200)
		expect(response.body).toStrictEqual({
			count: 3,
			results: [makePokemonCard({ id: 3, name: "venusaur" })],
		})
		expect(pokeApi).toHaveBeenCalledTimes(3)
	})

	it("rejects a type that is not present in the PokeAPI type list", async () => {
		pokeApi.mockResolvedValueOnce(typeList)

		const response = await request(app).get("/pokemons/type/not-a-type")

		expect(response.statusCode).toBe(400)
		expect(response.body).toStrictEqual({ message: "Invalid Pokémon type" })
		expect(pokeApi).toHaveBeenCalledExactlyOnceWith(typeListEndpoint)
	})

	it("rejects malformed pagination and search parameters", async () => {
		const invalidPagination = await request(app).get("/pokemons/type/grass").query({ limit: "0" })

		const invalidQuery = await request(app)
			.get("/pokemons/type/grass")
			.query({ q: "x".repeat(101) })

		expect(invalidPagination.statusCode).toBe(400)
		expect(invalidQuery.statusCode).toBe(400)
		expect(pokeApi).not.toHaveBeenCalled()
	})

	it("returns a gateway error when the PokeAPI type catalogue is malformed", async () => {
		pokeApi.mockResolvedValueOnce({
			count: 2,
			results: [{ name: "fire", url: "https://example.com/type/fire" }],
		})

		const response = await request(app).get("/pokemons/types")

		expect(response.statusCode).toBe(502)
		expect(response.body).toStrictEqual({
			message: "External service returned an invalid response",
		})
	})

	it("returns a gateway error when the selected type response is malformed", async () => {
		pokeApi.mockResolvedValueOnce(typeList).mockResolvedValueOnce({
			pokemon: [{ pokemon: { name: "bulbasaur", url: "https://example.com/1" } }],
		})

		const response = await request(app).get("/pokemons/type/grass")

		expect(response.statusCode).toBe(502)
		expect(response.body).toStrictEqual({
			message: "External service returned an invalid response",
		})
	})
})
