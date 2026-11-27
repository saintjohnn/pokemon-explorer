import { Router } from "express"
import { env } from "../config/env.js"
import { createApiLimiter } from "../middleware/rate-limit.js"
import {
	createPaginationView,
	getOffsetForPage,
	POKEMONS_PER_PAGE,
	parsePage,
} from "../utils/pagination.js"

class BackendResponseError extends Error {
	constructor(message, statusCode = 502, body = null) {
		super(message)
		this.name = "BackendResponseError"
		this.statusCode = statusCode
		this.body = body
	}
}

const router = Router()
const backendUrl = env.backendUrl
const backendRequestTimeoutMs = 10_000
const apiLimiter = createApiLimiter()

function parseBoundedInteger(value, fallback, minimum, maximum) {
	if (value === undefined) return fallback
	if (typeof value !== "string" || !/^\d+$/.test(value)) return null

	const parsed = Number(value)

	return Number.isSafeInteger(parsed) && parsed >= minimum && parsed <= maximum ? parsed : null
}

async function fetchBackendJson(url) {
	let response

	try {
		response = await fetch(url, {
			signal: AbortSignal.timeout(backendRequestTimeoutMs),
			headers: { Accept: "application/json" },
		})
	} catch (error) {
		if (error.name === "TimeoutError" || error.name === "AbortError") {
			throw new BackendResponseError("Backend request timed out", 504)
		}

		throw new BackendResponseError("Unable to reach backend", 502)
	}

	const contentType = response.headers.get("content-type") ?? ""
	if (!contentType.toLowerCase().includes("application/json")) {
		throw new BackendResponseError("Backend returned a non-JSON response", 502)
	}

	let body
	try {
		body = await response.json()
	} catch {
		throw new BackendResponseError("Backend returned invalid JSON", 502)
	}

	if (!response.ok) {
		throw new BackendResponseError(
			typeof body?.message === "string" ? body.message : "Backend request failed",
			response.status,
			body,
		)
	}

	return body
}

async function fetchPokemonPage(page) {
	const offset = getOffsetForPage(page, POKEMONS_PER_PAGE)
	const searchParams = new URLSearchParams({
		limit: String(POKEMONS_PER_PAGE),
		offset: String(offset),
	})

	return fetchBackendJson(`${backendUrl}/pokemons?${searchParams}`)
}

router.get("/", async (req, res, next) => {
	try {
		const page = parsePage(req.query.page)
		const paginatedResponse = await fetchPokemonPage(page)
		const pagination = createPaginationView({
			count: paginatedResponse.count,
			limit: POKEMONS_PER_PAGE,
			currentPage: page,
		})

		if (page > pagination.totalPages) {
			return res.status(404).render("not-found", {
				title: "Page not found | Pokédex",
			})
		}

		return res.render("home", {
			title: "Pokédex",
			pokemons: paginatedResponse.results,
			count: paginatedResponse.count,
			pageCount: paginatedResponse.results.length,
			pagination,
		})
	} catch (error) {
		return next(error)
	}
})

router.get("/api/pokemons", apiLimiter, async (req, res, next) => {
	try {
		const limit = parseBoundedInteger(req.query.limit, POKEMONS_PER_PAGE, 1, 150)
		const offset = parseBoundedInteger(req.query.offset, 0, 0, 1_000_000)

		if (limit === null || offset === null) {
			return res.status(400).json({ message: "Invalid pagination parameters" })
		}

		const searchParams = new URLSearchParams({
			limit: String(limit),
			offset: String(offset),
		})
		const body = await fetchBackendJson(`${backendUrl}/pokemons?${searchParams}`)

		return res.status(200).json(body)
	} catch (error) {
		return next(error)
	}
})

router.get("/api/types", apiLimiter, async (_req, res, next) => {
	try {
		const body = await fetchBackendJson(`${backendUrl}/pokemons/types`)
		return res.status(200).json(body)
	} catch (error) {
		return next(error)
	}
})

router.get("/api/pokemons/type/:type", apiLimiter, async (req, res, next) => {
	try {
		const type = req.params.type
		if (!/^[a-z-]+$/.test(type)) {
			return res.status(400).json({ message: "Invalid Pokémon type" })
		}

		const limit = parseBoundedInteger(req.query.limit, POKEMONS_PER_PAGE, 1, 150)
		const offset = parseBoundedInteger(req.query.offset, 0, 0, 1_000_000)
		if (req.query.q !== undefined && typeof req.query.q !== "string") {
			return res.status(400).json({ message: "Invalid Pokémon type filter parameters" })
		}

		const query = typeof req.query.q === "string" ? req.query.q.trim() : ""

		if (limit === null || offset === null || query.length > 100) {
			return res.status(400).json({ message: "Invalid Pokémon type filter parameters" })
		}

		const searchParams = new URLSearchParams({
			limit: String(limit),
			offset: String(offset),
		})
		if (query) searchParams.set("q", query)

		const body = await fetchBackendJson(
			`${backendUrl}/pokemons/type/${encodeURIComponent(type)}?${searchParams}`,
		)

		return res.status(200).json(body)
	} catch (error) {
		return next(error)
	}
})

router.get("/api/pokemons/search", apiLimiter, async (req, res, next) => {
	try {
		const query = typeof req.query.q === "string" ? req.query.q.trim() : ""
		const limit = parseBoundedInteger(req.query.limit, POKEMONS_PER_PAGE, 1, 150)
		const offset = parseBoundedInteger(req.query.offset, 0, 0, 1_000_000)

		if (!query || query.length > 100) {
			return res.status(400).json({
				message: query
					? "Search query must contain at most 100 characters"
					: "A search query is required",
			})
		}

		if (limit === null || offset === null) {
			return res.status(400).json({ message: "Invalid pagination parameters" })
		}

		const searchParams = new URLSearchParams({
			q: query,
			limit: String(limit),
			offset: String(offset),
		})
		const body = await fetchBackendJson(`${backendUrl}/pokemons/search?${searchParams}`)

		return res.status(200).json(body)
	} catch (error) {
		return next(error)
	}
})

router.get("/pokemons/:id", async (req, res, next) => {
	try {
		const { id } = req.params
		const pokemon = await fetchBackendJson(`${backendUrl}/pokemons/${encodeURIComponent(id)}`)

		return res.render("pokemon", {
			title: `${pokemon.name} | Pokédex`,
			pokemon,
		})
	} catch (error) {
		if (error instanceof BackendResponseError && [400, 404].includes(error.statusCode)) {
			return res.status(404).render("not-found", {
				title: "Pokémon not found | Pokédex",
			})
		}

		return next(error)
	}
})

export default router
