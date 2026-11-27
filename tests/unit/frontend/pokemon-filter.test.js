import { readFile } from "node:fs/promises"
import {
	buildPokemonListUrl,
	getNextTypeOptionIndex,
	getPokemonSummary,
	getPokemonTypeSelection,
	getTypeIconPaths,
	normalizePokemonType,
	POKEMON_TYPE_COLORS,
	POKEMON_TYPE_ICONS,
} from "../../../frontend/public/javascript/pokemon-filter.js"

describe("Pokémon filter helpers", () => {
	it("builds the unfiltered list URL", () => {
		expect(buildPokemonListUrl()).toBe("/api/pokemons?limit=50&offset=0")
	})

	it("builds a name-search URL with pagination", () => {
		expect(buildPokemonListUrl({ query: "  pika ", page: 3, limit: 50 })).toBe(
			"/api/pokemons/search?limit=50&offset=100&q=pika",
		)
	})

	it("builds a type-filter URL", () => {
		expect(buildPokemonListUrl({ type: "fire", page: 2 })).toBe(
			"/api/pokemons/type/fire?limit=50&offset=50",
		)
	})

	it("combines the type filter and name search", () => {
		expect(buildPokemonListUrl({ type: "grass", query: " ivy ", page: 2 })).toBe(
			"/api/pokemons/type/grass?limit=50&offset=50&q=ivy",
		)
	})

	it("normalizes a valid type and ignores invalid values", () => {
		expect(normalizePokemonType("  Flying ")).toBe("flying")
		expect(normalizePokemonType("all")).toBe("")
		expect(normalizePokemonType("../fire")).toBe("")
		expect(normalizePokemonType(null)).toBe("")
	})

	it("provides SVG path data for every currently supported PokéAPI type", () => {
		const expectedTypes = [
			"normal",
			"fighting",
			"flying",
			"poison",
			"ground",
			"rock",
			"bug",
			"ghost",
			"steel",
			"fire",
			"water",
			"grass",
			"electric",
			"psychic",
			"ice",
			"dragon",
			"dark",
			"fairy",
			"stellar",
			"unknown",
			"shadow",
		]

		for (const type of expectedTypes) {
			expect(POKEMON_TYPE_ICONS[type], `${type} should have an SVG icon`).toBeDefined()
			expect(getTypeIconPaths(type).length).toBeGreaterThan(0)
			expect(POKEMON_TYPE_COLORS[type]).toBeDefined()
		}
	})

	it("uses a safe fallback icon for unknown type names", () => {
		expect(getTypeIconPaths("not-a-type")).toStrictEqual(POKEMON_TYPE_ICONS.unknown)
	})

	it("returns the selected type label and icon, or the All types default", () => {
		const types = [{ name: "grass" }, { name: "fire" }]

		expect(getPokemonTypeSelection("grass", types)).toStrictEqual({
			type: "grass",
			label: "Grass",
			iconType: "grass",
		})
		expect(getPokemonTypeSelection("", types)).toStrictEqual({
			type: "",
			label: "All types",
			iconType: "all",
		})
	})

	it.each([
		["ArrowDown", 1, 3, 2],
		["ArrowDown", 2, 3, 2],
		["ArrowUp", 1, 3, 0],
		["ArrowUp", 0, 3, 0],
		["Home", 2, 4, 0],
		["End", 0, 4, 3],
	])("moves listbox focus with %s", (key, current, count, expected) => {
		expect(getNextTypeOptionIndex(current, count, key)).toBe(expected)
	})

	it("keeps focus unchanged for unrelated keys and handles an empty list", () => {
		expect(getNextTypeOptionIndex(1, 3, "Tab")).toBe(1)
		expect(getNextTypeOptionIndex(0, 0, "ArrowDown")).toBe(-1)
	})

	it("formats the visible page count and matching total for every list mode", () => {
		expect(getPokemonSummary(50, 62)).toBe("Showing 50 on this page · 62 matching Pokémon total")
		expect(getPokemonSummary(18, 18)).toBe("Showing 18 on this page · 18 matching Pokémon total")
		expect(getPokemonSummary(0, 0)).toBe("Showing 0 on this page · 0 matching Pokémon total")
		expect(getPokemonSummary(-1, -1)).toBe("Showing 0 on this page · 0 matching Pokémon total")
	})

	it("keeps the Home dropdown and idle floating animation in the stylesheet", async () => {
		const css = (await Promise.all(
			["base.css", "home.css", "favorites.css", "controls.css"].map((file) =>
				readFile(new URL(`../../../frontend/public/css/${file}`, import.meta.url), "utf8"),
			),
		)).join("\n")

		expect(css).toContain(".pokemon-type-filter__options")
		expect(css).toContain(".pokemon-type-filter__option-icon")
		expect(css).toContain("@keyframes pokemon-home-float")
		expect(css).toContain(".pokemon-type-filter__trigger")
		expect(css).toContain(".pokemon-type-filter__options[hidden]")
		expect(css).toContain("width: 1.8rem")
		expect(css).toContain("width: min(100% - 2rem, 1200px)")
		expect(css).toContain("prefers-reduced-motion: reduce")

		const template = await readFile(
			new URL("../../../frontend/views/home.handlebars", import.meta.url),
			"utf8",
		)
		expect(template).toContain("data-type-filter-trigger")
		expect(template).toContain('role="listbox"')
		expect(template).toContain("data-type-options")
		expect(template).toContain("data-pokemon-summary")
	})

	it("keeps the current Pokémon cards visible while a debounced search is running", async () => {
		const script = await readFile(
			new URL("../../../frontend/public/javascript/app.js", import.meta.url),
			"utf8",
		)

		expect(script).toContain('preserveContent = false')
		expect(script).toContain('if (!preserveContent) renderSkeletons()')
		expect(script).toContain('visual: !preserveContent')
		expect(script).toContain('loadPokemonList({ query, type, page: 1, preserveContent: true })')
	})

	it("keeps only the Poké Ball on details and spins it in opposite directions", async () => {
		const template = await readFile(
			new URL("../../../frontend/views/pokemon.handlebars", import.meta.url),
			"utf8",
		)
		expect(template).toContain("data-pokemon-reveal")
		expect(template).toContain("pokemon-details__reveal-ball")
		expect(template).not.toContain("data-reveal-name")

		const script = await readFile(
			new URL("../../../frontend/public/javascript/app.js", import.meta.url),
			"utf8",
		)
		expect(script).toContain('playSpin("forward")')
		expect(script).toContain('playSpin("backward")')
	})

	it("provides persistent favorites, a favorites tab, and gold card feedback", async () => {
		const home = await readFile(
			new URL("../../../frontend/views/home.handlebars", import.meta.url),
			"utf8",
		)
		const details = await readFile(
			new URL("../../../frontend/views/pokemon.handlebars", import.meta.url),
			"utf8",
		)
		const script = await readFile(
			new URL("../../../frontend/public/javascript/app.js", import.meta.url),
			"utf8",
		)
		const css = (await Promise.all(
			["base.css", "home.css", "favorites.css", "controls.css"].map((file) =>
				readFile(new URL(`../../../frontend/public/css/${file}`, import.meta.url), "utf8"),
			),
		)).join("\n")

		expect(home).toContain("data-favorites-toggle")
		expect(home).toContain("data-favorites-settings")
		expect(home).toContain('aria-controls="pokemon-favorites-backup"')
		expect(home).not.toContain("pokemon-favorites__settings")
		expect(home).toContain("pokemon-favorites__collection-hint")
		expect(home).toContain("data-favorite-toggle")
		expect(details).toContain("data-detail-favorite-toggle")
		expect(script).toContain('"pokenexus-favorites"')
		expect(script).toContain("renderFavoritePokemons")
		expect(css).toContain("@keyframes favorite-card-fill")
		expect(css).toContain("@keyframes favorite-card-empty")
		expect(css).toContain(".pokemon-details__content.is-favorite")
		expect(css).toContain(".pokemon-favorites__collection-toggle")
		expect(css).toContain("#fff0a3")
		expect(css).toContain("background: var(--color-surface);")
	})
})
