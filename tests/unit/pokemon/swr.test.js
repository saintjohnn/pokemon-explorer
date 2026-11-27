import { env } from "../../../backend/config/env.js"
import { clearPokemonCache, setPokemonCache } from "../../../backend/src/cache/pokemon.cache.js"
import pokemonListCache from "../../../backend/src/cache/pokemon-list.cache.js"
import pokeApi from "../../../backend/src/clients/pokeapi.client.js"
import PokemonService from "../../../backend/src/services/pokemon.service.js"
import makePokemon from "../../factories/pokemon.factory.js"
import makePokemonCard from "../../factories/pokemon-card.factory.js"

vi.mock("../../../backend/src/clients/pokeapi.client.js", () => ({
	default: vi.fn(),
}))

const pokemonListCacheKey = env.pokemonListCacheKey
const service = new PokemonService()
const pokemon = makePokemon()
const pokemonCard = makePokemonCard()
const page = { count: 1302, results: [pokemonCard] }
const list = {
	count: 1302,
	results: [{ url: "https://pokeapi.co/api/v2/pokemon/1/" }],
}
const page1CacheKey = `${pokemonListCacheKey}:limit=50:offset=0`
const page2CacheKey = `${pokemonListCacheKey}:limit=50:offset=50`

beforeEach(() => {
	vi.clearAllMocks()
	clearPokemonCache()
	pokemonListCache.flushAll()
})

afterEach(() => {
	vi.restoreAllMocks()
})

describe("SWR cache behavior", () => {
	it("should return fresh cache for the requested page without calling the API", async () => {
		//Arrange
		setPokemonCache(page1CacheKey, page, Date.now())

		//Act
		const pokemonResponse = await service.getPokemons()

		//Assert
		expect(pokemonResponse).toStrictEqual(page)
		expect(pokeApi).not.toHaveBeenCalled()
	})

	it("should use a distinct cache entry for each pagination page", async () => {
		//Arrange
		const page2 = { count: 1302, results: [makePokemonCard({ id: 2 })] }

		setPokemonCache(page1CacheKey, page, Date.now())
		setPokemonCache(page2CacheKey, page2, Date.now())

		//Act + Assert
		await expect(service.getPokemons()).resolves.toStrictEqual(page)
		await expect(service.getPokemons({ limit: 50, offset: 50 })).resolves.toStrictEqual(page2)

		expect(pokeApi).not.toHaveBeenCalled()
	})

	it("should return stale data immediately and refresh the requested page in background", async () => {
		//Arrange
		setPokemonCache(page1CacheKey, page, Date.now() - env.cacheFreshTtlMs - 1)

		pokeApi.mockResolvedValueOnce(list).mockResolvedValueOnce(pokemon)

		//Act
		const pokemonResponse = await service.getPokemons()

		//Assert
		expect(pokemonResponse).toStrictEqual(page)

		await vi.waitFor(() => expect(pokeApi).toHaveBeenCalledTimes(2))
		expect(pokeApi).toHaveBeenNthCalledWith(1, "pokemon?limit=50&offset=0")
	})

	it("should fetch synchronously when the requested page is expired", async () => {
		//Arrange
		setPokemonCache(page1CacheKey, page, Date.now() - env.cacheStaleTtlMs - 1)

		pokeApi.mockResolvedValueOnce(list).mockResolvedValueOnce(pokemon)

		//Act
		const pokemonResponse = await service.getPokemons()

		//Assert
		expect(pokemonResponse).toStrictEqual(page)
		expect(pokeApi).toHaveBeenCalledTimes(2)
	})

	it("should preserve stale data when background refresh fails", async () => {
		// Arrange
		setPokemonCache(page1CacheKey, page, Date.now() - env.cacheFreshTtlMs - 1)

		const refreshError = new Error("PokeAPI unavailable")

		pokeApi.mockResolvedValueOnce(list).mockRejectedValueOnce(refreshError)

		const consoleErrorSpy = vi.spyOn(console, "error").mockImplementation(() => {})

		// Act
		const pokemonResponse = await service.getPokemons()

		// Assert
		expect(pokemonResponse).toStrictEqual(page)

		await vi.waitFor(() => {
			expect(consoleErrorSpy).toHaveBeenCalledWith("background cache refresh failed", refreshError)
		})
	})

	it("should cache the freshly fetched paginated response under its page key", async () => {
		//Arrange
		pokeApi.mockResolvedValueOnce(list).mockResolvedValueOnce(pokemon)

		//Act
		await service.getPokemons({ limit: 50, offset: 50 })

		//Assert
		expect(pokeApi).toHaveBeenNthCalledWith(1, "pokemon?limit=50&offset=50")
		expect(await service.getPokemons({ limit: 50, offset: 50 })).toStrictEqual(page)
		expect(pokeApi).toHaveBeenCalledTimes(2)
	})
	it("should return fresh cached search results without calling PokeAPI", async () => {
		const key = "pokemon-search:q=pika:limit=50:offset=0"
		const cachedSearch = { count: 1, results: [makePokemonCard({ id: 25, name: "pikachu" })] }
		setPokemonCache(key, cachedSearch, Date.now())

		await expect(service.searchPokemons("pika")).resolves.toStrictEqual(cachedSearch)
		expect(pokeApi).not.toHaveBeenCalled()
	})

	it("should serve stale search results and refresh them in the background", async () => {
		const key = "pokemon-search:q=pika:limit=50:offset=0"
		const staleSearch = { count: 1, results: [makePokemonCard({ id: 25, name: "pikachu" })] }
		setPokemonCache(key, staleSearch, Date.now() - env.cacheFreshTtlMs - 1)
		pokemonListCache.set("pokemon-list", [
			{ name: "pikachu", url: "https://pokeapi.co/api/v2/pokemon/25/" },
		])
		pokeApi.mockResolvedValueOnce(pokemon)

		await expect(service.searchPokemons("pika")).resolves.toStrictEqual(staleSearch)
		await vi.waitFor(() => expect(pokeApi).toHaveBeenCalledOnce())
	})

	it("should coalesce concurrent cache misses for the same search using singleFlight", async () => {
		pokemonListCache.set("pokemon-list", [
			{ name: "pikachu", url: "https://pokeapi.co/api/v2/pokemon/25/" },
		])
		pokeApi.mockResolvedValueOnce(pokemon)

		const [first, second, third] = await Promise.all([
			service.searchPokemons("pika"),
			service.searchPokemons("pika"),
			service.searchPokemons("pika"),
		])

		expect(first).toStrictEqual(second)
		expect(second).toStrictEqual(third)
		expect(pokeApi).toHaveBeenCalledExactlyOnceWith("https://pokeapi.co/api/v2/pokemon/25/")
	})

	it("should refetch an expired search cache entry after Stale TTL", async () => {
		const key = "pokemon-search:q=pika:limit=50:offset=0"
		setPokemonCache(
			key,
			{ count: 1, results: [makePokemonCard({ id: 25, name: "pikachu" })] },
			Date.now() - env.cacheStaleTtlMs - 1,
		)
		pokemonListCache.set("pokemon-list", [
			{ name: "pikachu", url: "https://pokeapi.co/api/v2/pokemon/25/" },
		])
		pokeApi.mockResolvedValueOnce(pokemon)

		const result = await service.searchPokemons("pika")

		expect(result.count).toBe(1)
		expect(result.results).toHaveLength(1)
		expect(pokeApi).toHaveBeenCalledExactlyOnceWith("https://pokeapi.co/api/v2/pokemon/25/")
	})
})
