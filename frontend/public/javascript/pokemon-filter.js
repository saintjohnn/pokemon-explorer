export const POKEMON_TYPE_COLORS = Object.freeze({
	normal: "#a8a77a",
	fighting: "#c22e28",
	flying: "#a98ff3",
	poison: "#a33ea1",
	ground: "#e2bf65",
	rock: "#b6a136",
	bug: "#a6b91a",
	ghost: "#735797",
	steel: "#b7b7ce",
	fire: "#ee8130",
	water: "#6390f0",
	grass: "#7ac74c",
	electric: "#f7d02c",
	psychic: "#f95587",
	ice: "#96d9d6",
	dragon: "#6f35fc",
	dark: "#705746",
	fairy: "#d685ad",
	stellar: "#4c9fdb",
	unknown: "#858585",
	shadow: "#575757",
	all: "var(--color-accent)",
})

export const POKEMON_TYPE_ICONS = Object.freeze({
	normal: ["M5 12h14", "M12 5v14", "M7.5 7.5l9 9", "M16.5 7.5l-9 9"],
	fighting: [
		"M7 11V7a2 2 0 0 1 4 0v3-5a2 2 0 0 1 4 0v5-3a2 2 0 0 1 4 0v7c0 4-2.5 6-6 6h-1c-2 0-3.5-1-4.5-2.5L5 14a2 2 0 0 1 2-3z",
	],
	flying: ["M2 13c5-1 8-5 11-9 0 5-1 8-4 11 4-1 8-1 13 1-6 3-12 4-20-3z"],
	poison: ["M12 3c3 4 6 7 6 11a6 6 0 0 1-12 0c0-4 3-7 6-11z", "M9 14h.01M15 14h.01"],
	ground: ["M3 18l5-7 3 3 3-6 7 10H3z"],
	rock: ["M4 18l1-9 6-5 7 3 2 11H4z", "M5 9l6 2 7-4"],
	bug: ["M12 7v13", "M8 9 5 6M16 9l3-3M8 14H4M16 14h4M9 6l3-3 3 3", "M8 20l-2 2M16 20l2 2"],
	ghost: ["M6 20V10a6 6 0 0 1 12 0v10l-3-2-3 2-3-2-3 2z", "M9 11h.01M15 11h.01"],
	steel: ["M12 2 20 6v6c0 5-3.5 8-8 10-4.5-2-8-5-8-10V6l8-4z", "m8 12 2.5 2.5L16 9"],
	fire: [
		"M12 22c-4 0-7-3-7-7 0-3 2-5 4-8 0 3 2 4 2 4 1-4 4-6 4-9 4 5 6 9 6 13 0 4-4 7-9 7z",
		"M12 18c-2 0-3-1-3-3 0-1 1-2 2-3 0 2 2 2 2 3 1-1 1-2 1-2 1 1 2 2 2 3 0 1-2 2-4 2z",
	],
	water: ["M12 2C9 7 5 11 5 15a7 7 0 0 0 14 0c0-4-4-8-7-13z", "M9 16a3 3 0 0 0 3 3"],
	grass: ["M20 4C10 4 4 8 4 15c0 3 2 5 5 5 7 0 11-6 11-16z", "M4 20c4-5 7-8 13-12"],
	electric: ["M13 2 5 13h6l-1 9 9-12h-6l0-8z"],
	psychic: ["M12 21v-5", "M5 16a7 7 0 1 1 14 0c0 2-2 3-4 3H9c-2 0-4-1-4-3z", "M9 10h.01M15 10h.01"],
	ice: ["M12 2v20M4 7l16 10M20 7 4 17", "m9 4 3-2 3 2M9 20l3 2 3-2"],
	dragon: ["M4 18c3-1 4-4 4-7 2 1 3 2 4 4 1-5 4-8 8-10-1 5-1 8-4 11-3 3-7 3-12 2z", "M15 11h.01"],
	dark: ["M19 15A8 8 0 0 1 9 5a8 8 0 1 0 10 10z"],
	fairy: ["m12 2 2.2 6.8L21 11l-6.8 2.2L12 20l-2.2-6.8L3 11l6.8-2.2L12 2z", "M19 16v4M17 18h4"],
	stellar: [
		"M12 2l2.3 6.7L21 11l-6.7 2.3L12 20l-2.3-6.7L3 11l6.7-2.3L12 2z",
		"M5 3v3M3.5 4.5h3M19 17v4M17 19h4",
	],
	unknown: [
		"M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18z",
		"M9.5 9a2.5 2.5 0 1 1 4.3 1.7c-1 .9-1.8 1.2-1.8 2.8",
		"M12 17h.01",
	],
	shadow: ["M4 18c3-1 4-5 4-9 2 2 3 3 4 3 2-4 5-6 8-7-1 6-2 11-7 14-3 1-6 0-9-1z"],
	all: ["M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20z", "M2 12h20", "M12 2a15 15 0 0 1 0 20"],
})

export function normalizePokemonType(value) {
	if (typeof value !== "string") return ""
	const normalized = value.trim().toLowerCase()
	return normalized === "all" || !/^[a-z-]+$/.test(normalized) ? "" : normalized
}

export function buildPokemonListUrl({ query = "", type = "", page = 1, limit = 50 } = {}) {
	const normalizedQuery = typeof query === "string" ? query.trim() : ""
	const normalizedType = normalizePokemonType(type)
	const offset = (page - 1) * limit
	const params = new URLSearchParams({
		limit: String(limit),
		offset: String(offset),
	})

	if (normalizedQuery) params.set("q", normalizedQuery)

	if (normalizedType) {
		return `/api/pokemons/type/${encodeURIComponent(normalizedType)}?${params}`
	}

	if (normalizedQuery) {
		return `/api/pokemons/search?${params}`
	}

	return `/api/pokemons?${params}`
}

export function getPokemonSummary(pageCount, totalCount) {
	const safePageCount = Number.isSafeInteger(pageCount) && pageCount >= 0 ? pageCount : 0
	const safeTotalCount = Number.isSafeInteger(totalCount) && totalCount >= 0 ? totalCount : 0

	return `Showing ${safePageCount} on this page · ${safeTotalCount} matching Pokémon total`
}

export function getTypeIconPaths(type) {
	return POKEMON_TYPE_ICONS[type] ?? POKEMON_TYPE_ICONS.unknown
}

export function getPokemonTypeSelection(type, availableTypes = []) {
	const normalizedType = normalizePokemonType(type)
	const selectedType = availableTypes.find(({ name }) => name === normalizedType)

	return {
		type: selectedType?.name ?? "",
		label: selectedType
			? selectedType.name.charAt(0).toUpperCase() + selectedType.name.slice(1)
			: "All types",
		iconType: selectedType?.name ?? "all",
	}
}

export function getNextTypeOptionIndex(currentIndex, optionCount, key) {
	if (!Number.isInteger(optionCount) || optionCount <= 0) return -1

	if (key === "Home") return 0
	if (key === "End") return optionCount - 1
	if (key === "ArrowDown") return Math.min(optionCount - 1, currentIndex + 1)
	if (key === "ArrowUp") return Math.max(0, currentIndex - 1)

	return currentIndex
}
