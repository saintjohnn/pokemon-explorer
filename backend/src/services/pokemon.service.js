import { env } from "../../config/env.js"
import { deletePokemonCache, getPokemonCache, setPokemonCache } from "../cache/pokemon.cache.js"
import pokemonListCache from "../cache/pokemon-list.cache.js"
import pokeApi from "../clients/pokeapi.client.js"
import BadRequestError from "../errors/bad-request.error.js"
import NotFoundError from "../errors/not-found.error.js"
import ValidationError from "../errors/validation.error.js"
import { mapPokemonCard, mapPokemonDetails } from "../mappers/pokemon/pokemon.mapper.js"
import { MAX_POKEMON_LIMIT, MAX_POKEMON_OFFSET } from "../schemas/pagination.schema.js"
import {
	pokeApiPokemonCardResponseSchema,
	pokemonCardSchema,
	pokemonDetailsSchema,
	pokemonResponseSchema,
	pokemonResultSchema,
	pokemonSearchResultSchema,
	pokemonSpeciesResponseSchema,
	pokemonTypeListSchema,
	pokemonTypeResponseSchema,
} from "../schemas/pokemon.schema.js"
import { singleFlight } from "../utils/single-flight.js"

const pokemonFetchBatchSize = 20
const pokemonListCacheKey = env.pokemonListCacheKey

export default class PokemonService {
	async getPokemons(pagination = {}) {
		const { limit, offset } = this.#normalizePagination(pagination)

		const cacheKey = `${pokemonListCacheKey}:limit=${limit}:offset=${offset}`

		const cachedEntry = getPokemonCache(cacheKey)

		const cachedState = this.#getCacheState(cachedEntry, cacheKey)

		if (cachedState === "fresh") {
			return cachedEntry.value
		}

		if (cachedState === "stale") {
			this.#refreshPokemonsInBackground(cacheKey, limit, offset)

			return cachedEntry.value
		}

		return singleFlight(cacheKey, () => this.#fetchAndCachePokemons(cacheKey, limit, offset))
	}

	async searchPokemons(query, pagination = {}) {
		const normalizedQuery = query.trim().toLowerCase()

		const { limit, offset } = this.#normalizePagination(pagination)

		if (!normalizedQuery) {
			return { count: 0, results: [] }
		}

		if (normalizedQuery.length > 100) {
			throw new BadRequestError("Invalid search query")
		}

		const searchCacheKey = `pokemon-search:q=${normalizedQuery}:limit=${limit}:offset=${offset}`
		const cachedSearch = getPokemonCache(searchCacheKey)

		const cachedState = this.#getCacheState(cachedSearch, searchCacheKey)

		if (cachedState === "fresh") {
			return cachedSearch.value
		}

		if (cachedState === "stale") {
			this.#refreshSearchInBackground(searchCacheKey, normalizedQuery, limit, offset)

			return cachedSearch.value
		}

		return singleFlight(searchCacheKey, () =>
			this.#fetchAndCacheSearch(searchCacheKey, normalizedQuery, limit, offset),
		)
	}

	async getPokemonTypes() {
		const cacheKey = "pokemon-types"
		const cachedTypes = pokemonListCache.get(cacheKey)

		if (cachedTypes !== undefined) {
			return {
				count: cachedTypes.length,
				results: cachedTypes.map((name) => ({ name })),
			}
		}

		const response = await pokeApi("type?limit=100&offset=0")
		const { results } = this.#validate(pokemonTypeListSchema, response)
		const types = results.map(({ name }) => name)

		pokemonListCache.set(cacheKey, types)

		return {
			count: types.length,
			results: types.map((name) => ({ name })),
		}
	}

	async getPokemonsByType(type, pagination = {}, query = "") {
		const normalizedType = type.trim().toLowerCase()
		const normalizedQuery = query.trim().toLowerCase()
		const availableTypes = await this.getPokemonTypes()

		if (!availableTypes.results.some(({ name }) => name === normalizedType)) {
			throw new BadRequestError("Invalid Pokémon type")
		}

		const { limit, offset } = this.#normalizePagination(pagination)
		const typeCacheKey = `pokemon-type:${normalizedType}`
		let typedPokemons = pokemonListCache.get(typeCacheKey)

		if (typedPokemons === undefined) {
			const response = await pokeApi(`type/${normalizedType}`)
			const { pokemon } = this.#validate(pokemonTypeResponseSchema, response)
			const uniquePokemons = new Map()

			for (const { pokemon: entry } of pokemon) {
				uniquePokemons.set(entry.name, entry)
			}

			typedPokemons = [...uniquePokemons.values()]
			pokemonListCache.set(typeCacheKey, typedPokemons)
		}

		const matchingPokemons = normalizedQuery
			? typedPokemons.filter(({ name }) => name.includes(normalizedQuery))
			: typedPokemons
		const matchingPage = matchingPokemons.slice(offset, offset + limit)
		const cards = []

		for (let index = 0; index < matchingPage.length; index += pokemonFetchBatchSize) {
			const batch = matchingPage.slice(index, index + pokemonFetchBatchSize)
			const batchCards = await Promise.all(batch.map(({ url }) => this.#getPokemonCard(url)))
			cards.push(...batchCards)
		}

		return {
			count: matchingPokemons.length,
			results: cards,
		}
	}

	async getPokemonById(id) {
		this.#validatePokemonId(id)

		const pokemon = await pokeApi(`pokemon/${id}`)

		const validatedPokemon = this.#validate(pokemonResponseSchema, pokemon)

		const pokemonDescription = await this.#getPokemonDescription(validatedPokemon.species.url)

		const mapped = mapPokemonDetails(validatedPokemon, pokemonDescription)

		return this.#validate(pokemonDetailsSchema, mapped)
	}

	#getCacheState(entry, cacheKey) {
		if (!entry) {
			return "absent"
		}

		const age = Date.now() - entry.createdAt

		if (age < env.cacheFreshTtlMs) {
			return "fresh"
		}

		if (age < env.cacheStaleTtlMs) {
			return "stale"
		}

		deletePokemonCache(cacheKey)

		return "expired"
	}

	#refreshPokemonsInBackground(cacheKey, limit, offset) {
		singleFlight(cacheKey, () => this.#fetchAndCachePokemons(cacheKey, limit, offset)).catch(
			(error) => {
				console.error("background cache refresh failed", error)
			},
		)
	}

	async #fetchAndCachePokemons(cacheKey, limit, offset) {
		const cachedEntry = getPokemonCache(cacheKey)

		if (this.#getCacheState(cachedEntry, cacheKey) === "fresh") {
			return cachedEntry.value
		}

		const response = await pokeApi(`pokemon?limit=${limit}&offset=${offset}`)

		const { count, results } = this.#validate(pokemonResultSchema, response)

		const cards = []

		for (let index = 0; index < results.length; index += pokemonFetchBatchSize) {
			const batch = results.slice(index, index + pokemonFetchBatchSize)

			const batchCards = await Promise.all(batch.map(({ url }) => this.#getPokemonCard(url)))

			cards.push(...batchCards)
		}

		const page = { count, results: cards }

		setPokemonCache(cacheKey, page)

		return page
	}

	async #getPokemonList() {
		const cacheKey = "pokemon-list"
		const cachedPokemonList = pokemonListCache.get(cacheKey)

		if (cachedPokemonList !== undefined) {
			return cachedPokemonList
		}

		const response = await pokeApi("pokemon?limit=2000&offset=0")
		const { results } = this.#validate(pokemonSearchResultSchema, response)

		pokemonListCache.set(cacheKey, results)

		return results
	}

	async #getPokemonCard(url) {
		const pokemon = await pokeApi(url)

		const validatedPokemon = this.#validate(pokeApiPokemonCardResponseSchema, pokemon)

		const mapped = mapPokemonCard(validatedPokemon)

		return this.#validate(pokemonCardSchema, mapped)
	}

	#validatePokemonId(id) {
		if (!Number.isInteger(id) || id <= 0) {
			throw new NotFoundError("Pokemon not found")
		}
	}

	#validate(schema, data) {
		const parsed = schema.safeParse(data)

		if (!parsed.success) {
			console.error("External API response validation failed:", {
				issues: parsed.error.issues,
			})

			throw new ValidationError("External service returned an invalid response", {
				cause: parsed.error,
			})
		}

		return parsed.data
	}

	async #getPokemonDescription(speciesUrl) {
		const species = await pokeApi(speciesUrl)
		const validatedSpecies = this.#validate(pokemonSpeciesResponseSchema, species)

		const description = validatedSpecies.flavor_text_entries.find(
			({ language: { name } }) => name === "en",
		)

		if (!description) {
			throw new ValidationError("External API did not return an English description")
		}

		return description.flavor_text.replace(/\s+/g, " ").trim()
	}

	#normalizePagination({ limit = 50, offset = 0 } = {}) {
		return {
			limit: Math.min(Math.max(Math.trunc(limit), 1), MAX_POKEMON_LIMIT),
			offset: Math.min(Math.max(Math.trunc(offset), 0), MAX_POKEMON_OFFSET),
		}
	}

	#refreshSearchInBackground(cacheKey, query, limit, offset) {
		singleFlight(cacheKey, () => this.#fetchAndCacheSearch(cacheKey, query, limit, offset)).catch(
			(error) => {
				console.error("background search cache refresh failed", error)
			},
		)
	}

	async #fetchAndCacheSearch(cacheKey, query, limit, offset) {
		const cachedEntry = getPokemonCache(cacheKey)

		if (this.#getCacheState(cachedEntry, cacheKey) === "fresh") {
			return cachedEntry.value
		}

		const pokemonList = await this.#getPokemonList()

		const matches = pokemonList.filter(({ name }) => name.includes(query))

		const matchingPokemons = matches.slice(offset, offset + limit)
		const cards = []

		for (let index = 0; index < matchingPokemons.length; index += pokemonFetchBatchSize) {
			const batch = matchingPokemons.slice(index, index + pokemonFetchBatchSize)

			const batchCards = await Promise.all(batch.map(({ url }) => this.#getPokemonCard(url)))

			cards.push(...batchCards)
		}

		const data = {
			count: matches.length,
			results: cards,
		}

		setPokemonCache(cacheKey, data)

		return data
	}
}
