import { debounce, throttle } from "./async.js"
import {
	buildPokemonListUrl,
	getNextTypeOptionIndex,
	getPokemonSummary,
	getPokemonTypeSelection,
	getTypeIconPaths,
	normalizePokemonType,
	POKEMON_TYPE_COLORS,
} from "./pokemon-filter.js"

const THEME_STORAGE_KEY = "pokedex-theme"
const FAVORITES_STORAGE_KEY = "pokenexus-favorites"
const DEFAULT_LIMIT = 50
const SEARCH_DEBOUNCE_MS = 300
const PAGINATION_THROTTLE_MS = 250

const root = window.document.documentElement
const themeToggle = window.document.querySelector("[data-theme-toggle]")
const pagination = window.document.querySelector("[data-pagination]")
const pokemonGrid = document.querySelector("[data-pokemon-grid]")
const pokemonSummary = document.querySelector("[data-pokemon-summary]")
const pokemonSearch = document.querySelector("[data-pokemon-search]")
const pokemonReveal = document.querySelector("[data-pokemon-reveal]")

let activeListRequestId = 0
let activeListRequestController = null

function initializePokemonReveal() {
	if (!pokemonReveal) return

	const ball = pokemonReveal.querySelector(".pokemon-details__reveal-ball")
	if (!ball) return

	const playSpin = (direction) => {
		ball.classList.remove("is-spinning-forward", "is-spinning-backward")
		void ball.offsetWidth
		ball.classList.add(direction === "forward" ? "is-spinning-forward" : "is-spinning-backward")
	}

	ball.addEventListener("animationend", () => {
		ball.classList.remove("is-spinning-forward", "is-spinning-backward")
	})
	pokemonReveal.addEventListener("pointerenter", () => playSpin("forward"))
	pokemonReveal.addEventListener("pointerleave", () => playSpin("backward"))
	pokemonReveal.addEventListener("focusin", () => playSpin("forward"))
	pokemonReveal.addEventListener("focusout", (event) => {
		if (!pokemonReveal.contains(event.relatedTarget)) playSpin("backward")
	})
}

initializePokemonReveal()

const initialSearchParams = new URLSearchParams(window.location.search)
let activeSearchQuery = (initialSearchParams.get("q") ?? "").trim()
let activeType = normalizePokemonType(initialSearchParams.get("type") ?? "")
let activeFavoritesMode = initialSearchParams.get("favorites") === "1"
let activeFavoritesPage = Math.max(1, Number.parseInt(initialSearchParams.get("page") || "1", 10) || 1)
const DEFAULT_SORT = "id-asc"
let activeSort = initialSearchParams.get("sort") || DEFAULT_SORT
let currentPagePokemons = []
let listViewTransitionTimer = null
const favoritesToggle = document.querySelector("[data-favorites-toggle]")
const detailFavoriteToggle = document.querySelector("[data-detail-favorite-toggle]")
const detailCard = document.querySelector("[data-pokemon-detail-card]")
let detailFavoriteActionInProgress = false
let detailFavoriteLabelTimer = null

if (pokemonGrid) {
	currentPagePokemons = [...pokemonGrid.querySelectorAll("[data-pokemon-card]")].map((card) => ({
		id: Number(card.dataset.pokemonId),
		name: card.dataset.pokemonName ?? "",
		image: card.dataset.pokemonImage ?? "",
		types: [...card.querySelectorAll(".pokemon-card__type")].map((item) => item.textContent.trim()),
		height: Number(card.dataset.pokemonHeight) || null,
		weight: Number(card.dataset.pokemonWeight) || null,
		stats: (() => { try { return JSON.parse(card.dataset.pokemonStats || "{}"); } catch { return {}; } })(),
	}))
}

function getFavoritePokemons() {
	try {
		const saved = JSON.parse(window.localStorage.getItem(FAVORITES_STORAGE_KEY) ?? "[]")
		if (!Array.isArray(saved)) return []
		return saved
			.filter((pokemon) => pokemon && Number.isSafeInteger(Number(pokemon.id)) && typeof pokemon.name === "string")
			.map((pokemon) => ({
				id: Number(pokemon.id),
				name: pokemon.name,
				image: typeof pokemon.image === "string" ? pokemon.image : "",
				types: Array.isArray(pokemon.types) ? pokemon.types.filter((type) => typeof type === "string") : [],
				height: Number.isFinite(pokemon.height) ? pokemon.height : null,
				weight: Number.isFinite(pokemon.weight) ? pokemon.weight : null,
				stats: pokemon.stats && typeof pokemon.stats === "object" ? pokemon.stats : {},
			}))
	} catch {
		return []
	}
}

function saveFavoritePokemons(pokemons) {
	try {
		window.localStorage.setItem(FAVORITES_STORAGE_KEY, JSON.stringify(pokemons))
	} catch {
		// Favorites remain available for the current page even if storage is unavailable.
	}
}

const favoritesBackup = document.querySelector("[data-favorites-backup]")
const favoritesCollectionToggle = document.querySelector("[data-favorites-settings]")
const favoritesExportButton = document.querySelector("[data-favorites-export]")
const favoritesImportButton = document.querySelector("[data-favorites-import-trigger]")
const favoritesImportInput = document.querySelector("[data-favorites-import-input]")

function normalizeImportedPokemon(pokemon) {
	if (!pokemon || typeof pokemon !== "object" || !Number.isSafeInteger(Number(pokemon.id)) || Number(pokemon.id) <= 0 || typeof pokemon.name !== "string" || !pokemon.name.trim()) return null
	const stats = pokemon.stats && typeof pokemon.stats === "object" && !Array.isArray(pokemon.stats)
		? Object.fromEntries(Object.entries(pokemon.stats).filter(([key, value]) => SORT_STAT_KEYS.has(key) && Number.isFinite(Number(value))).map(([key, value]) => [key, Number(value)]))
		: {}
	return {
		id: Number(pokemon.id),
		name: pokemon.name.trim(),
		image: typeof pokemon.image === "string" ? pokemon.image : "",
		types: Array.isArray(pokemon.types) ? pokemon.types.filter((type) => typeof type === "string").slice(0, 2) : [],
		height: Number.isFinite(Number(pokemon.height)) && pokemon.height !== null ? Number(pokemon.height) : null,
		weight: Number.isFinite(Number(pokemon.weight)) && pokemon.weight !== null ? Number(pokemon.weight) : null,
		stats,
	}
}

function exportFavoritePokemons() {
	const favorites = getFavoritePokemons()
	const backup = { format: "pokenexus-favorites", version: 1, exportedAt: new Date().toISOString(), favorites }
	const blob = new Blob([JSON.stringify(backup, null, 2)], { type: "application/json" })
	const url = URL.createObjectURL(blob)
	const link = document.createElement("a")
	link.href = url
	link.download = `pokenexus-favorites-${new Date().toISOString().slice(0, 10)}.json`
	document.body.append(link)
	link.click()
	link.remove()
	URL.revokeObjectURL(url)
}

async function importFavoritePokemons(file) {
	if (!file) return
	if (file.size > 2 * 1024 * 1024) {
		window.alert("The favorites file is too large. Choose a JSON file smaller than 2 MB.")
		return
	}
	try {
		const data = JSON.parse(await file.text())
		if (data?.format !== "pokenexus-favorites" || data?.version !== 1 || !Array.isArray(data.favorites)) {
			throw new Error("This file is not a supported PokeNexus favorites backup.")
		}
		const imported = data.favorites.map(normalizeImportedPokemon).filter(Boolean)
		if (!imported.length && data.favorites.length) throw new Error("No valid Pokémon were found in this backup.")
		const merged = new Map(getFavoritePokemons().map((pokemon) => [pokemon.id, pokemon]))
		for (const pokemon of imported) merged.set(pokemon.id, pokemon)
		saveFavoritePokemons([...merged.values()])
		updateFavoriteControls()
		if (activeFavoritesMode) renderFavoritePokemons()
		window.alert(`${imported.length} Pokémon imported. Existing favorites were preserved; duplicate Pokémon were updated.`)
	} catch (error) {
		window.alert(error instanceof SyntaxError ? "The selected file contains invalid JSON." : error.message || "Could not import this favorites file.")
	} finally {
		if (favoritesImportInput) favoritesImportInput.value = ""
	}
}

favoritesExportButton?.addEventListener("click", exportFavoritePokemons)
favoritesImportButton?.addEventListener("click", () => favoritesImportInput?.click())
favoritesImportInput?.addEventListener("change", (event) => importFavoritePokemons(event.currentTarget.files?.[0]))
function setFavoritesSettingsOpen(isOpen) {
	if (!favoritesBackup || !favoritesCollectionToggle) return
	favoritesBackup.classList.toggle("is-open", isOpen)
	favoritesBackup.setAttribute("aria-hidden", String(!isOpen))
	favoritesCollectionToggle.setAttribute("aria-expanded", String(isOpen))
}

function syncFavoritesCollectionToggle(isFavoritesActive) {
	if (!favoritesCollectionToggle) return
	favoritesCollectionToggle.disabled = !isFavoritesActive
	if (!isFavoritesActive) setFavoritesSettingsOpen(false)
}

favoritesCollectionToggle?.addEventListener("click", () => {
	if (!activeFavoritesMode) return
	setFavoritesSettingsOpen(!favoritesBackup?.classList.contains("is-open"))
})

function getPokemonFromCard(card) {
	return {
		id: Number(card.dataset.pokemonId),
		name: card.dataset.pokemonName ?? "",
		image: card.dataset.pokemonImage ?? "",
		types: [...card.querySelectorAll(".pokemon-card__type")].map((item) => item.textContent.trim()),
		height: card.dataset.pokemonHeight ? Number(card.dataset.pokemonHeight) : null,
		weight: card.dataset.pokemonWeight ? Number(card.dataset.pokemonWeight) : null,
		stats: card.dataset.pokemonStats ? JSON.parse(card.dataset.pokemonStats) : {},
	}
}

function getPokemonFromDetails() {
	if (!detailCard) return null
	return {
		id: Number(detailCard.dataset.pokemonId),
		name: detailCard.dataset.pokemonName ?? "",
		image: detailCard.dataset.pokemonImage ?? "",
		types: [...detailCard.querySelectorAll(".pokemon-details__type")].map((item) => item.textContent.trim()),
		height: Number(detailCard.dataset.pokemonHeight) || null,
		weight: Number(detailCard.dataset.pokemonWeight) || null,
		stats: (() => { try { return JSON.parse(detailCard.dataset.pokemonStats || "{}"); } catch { return {}; } })(),
	}
}

function isPokemonFavorite(id, favorites = getFavoritePokemons()) {
	return favorites.some((pokemon) => Number(pokemon.id) === Number(id))
}

function updateDetailFavoriteLabel(favorite) {
	const label = detailFavoriteToggle?.querySelector("[data-detail-favorite-label]")
	if (!label) return
	const nextText = favorite ? "Remove from favorites" : "Add to favorites"
	if (label.textContent === nextText) return
	window.clearTimeout(detailFavoriteLabelTimer)
	label.classList.add("is-label-changing")
	detailFavoriteLabelTimer = window.setTimeout(() => {
		label.textContent = nextText
		requestAnimationFrame(() => label.classList.remove("is-label-changing"))
	}, 110)
}

function updateFavoriteControls() {
	const favorites = getFavoritePokemons()

	pokemonGrid?.querySelectorAll("[data-pokemon-card]").forEach((card) => {
		const favorite = isPokemonFavorite(card.dataset.pokemonId, favorites)
		const button = card.querySelector("[data-favorite-toggle]")
		card.classList.toggle("is-favorite", favorite)
		button?.setAttribute("aria-pressed", String(favorite))
		button?.setAttribute("aria-label", `${favorite ? "Remove" : "Add"} ${card.dataset.pokemonName} ${favorite ? "from" : "to"} favorites`)
	})

	if (detailCard) {
		const favorite = isPokemonFavorite(detailCard.dataset.pokemonId, favorites)
		detailCard.classList.toggle("is-favorite", favorite)
		detailFavoriteToggle?.setAttribute("aria-pressed", String(favorite))
		updateDetailFavoriteLabel(favorite)
	}
}

function animateFavoriteSurface(element, wasFavorite) {
	const animationClass = wasFavorite ? "is-favorite-removing" : "is-favorite-animating"
	element.classList.remove("is-favorite-animating", "is-favorite-removing")
	void element.offsetWidth
	element.classList.add(animationClass)
	let finished = false
	const finish = () => {
		if (finished) return
		finished = true
		element.classList.remove(animationClass)
		element.classList.toggle("is-favorite", !wasFavorite)
	}
	const onAnimationEnd = (event) => {
		if (event.animationName !== "favorite-card-fill" && event.animationName !== "favorite-card-empty") return
		element.removeEventListener("animationend", onAnimationEnd)
		finish()
	}
	element.addEventListener("animationend", onAnimationEnd)
	window.setTimeout(() => {
		element.removeEventListener("animationend", onAnimationEnd)
		finish()
	}, 1050)
}

function transitionListView(render) {
	if (!pokemonGrid || !pokemonSummary) {
		render()
		return
	}
	window.clearTimeout(listViewTransitionTimer)
	pokemonGrid.classList.add("is-view-transitioning")
	pokemonSummary.classList.add("is-view-transitioning")
	listViewTransitionTimer = window.setTimeout(() => {
		render()
		window.requestAnimationFrame(() => {
			pokemonGrid.classList.remove("is-view-transitioning")
			pokemonSummary.classList.remove("is-view-transitioning")
		})
	}, 150)
}

function togglePokemonFavorite(pokemon, sourceCard = null) {
	if (!pokemon || !Number.isSafeInteger(pokemon.id) || !pokemon.name) return
	const favorites = getFavoritePokemons()
	const wasFavorite = isPokemonFavorite(pokemon.id, favorites)
	const nextFavorites = wasFavorite
		? favorites.filter((item) => Number(item.id) !== pokemon.id)
		: [...favorites.filter((item) => Number(item.id) !== pokemon.id), pokemon]

	saveFavoritePokemons(nextFavorites)
	updateFavoriteControls()

	if (sourceCard) {
		animateFavoriteSurface(sourceCard, wasFavorite)
		sourceCard.classList.add("favorite-star-dismissed")
		if (activeFavoritesMode && wasFavorite) {
			window.setTimeout(renderFavoritePokemons, 950)
		}
	} else if (detailCard && Number(detailCard.dataset.pokemonId) === pokemon.id) {
		animateFavoriteSurface(detailCard, wasFavorite)
	}

	if (activeFavoritesMode && !(sourceCard && wasFavorite)) renderFavoritePokemons()
}

function updateListHistory() {
	const params = new URLSearchParams()
	if (activeSearchQuery) params.set("q", activeSearchQuery)
	if (activeType) params.set("type", activeType)
	if (activeFavoritesMode) params.set("favorites", "1")
	if (activeFavoritesMode && activeFavoritesPage > 1) params.set("page", String(activeFavoritesPage))
	if (activeSort !== DEFAULT_SORT) params.set("sort", activeSort)
	const nextUrl = params.size ? `/?${params.toString()}` : "/"
	window.history.pushState({ query: activeSearchQuery, type: activeType, favorites: activeFavoritesMode, page: activeFavoritesMode ? activeFavoritesPage : 1, sort: activeSort }, "", nextUrl)
}

const SORT_STAT_KEYS = new Set(["hp", "attack", "defense", "special-attack", "special-defense", "speed"])

function getSortValue(pokemon, key) {
	if (key === "id") return Number(pokemon.id) || 0
	if (key === "name") return String(pokemon.name ?? "").toLocaleLowerCase()
	if (key === "height" || key === "weight") return Number(pokemon[key]) || 0
	if (SORT_STAT_KEYS.has(key)) return Number(pokemon.stats?.[key]) || 0
	return 0
}

function sortPokemons(pokemons) {
	const [key, direction] = activeSort.split(/-(?=[^-]+$)/)
	const descending = direction === "desc"
	return [...pokemons].sort((a, b) => {
		const first = getSortValue(a, key)
		const second = getSortValue(b, key)
		const comparison = typeof first === "string" ? first.localeCompare(second) : first - second
		return (descending ? -1 : 1) * comparison || Number(a.id) - Number(b.id)
	})
}

function updateSortHistory() {
	const params = new URLSearchParams(window.location.search)
	if (activeSort === DEFAULT_SORT) params.delete("sort")
	else params.set("sort", activeSort)
	const nextUrl = params.size ? `/?${params.toString()}` : "/"
	window.history.replaceState({ ...window.history.state, sort: activeSort }, "", nextUrl)
}

function renderSortedCurrentPage() {
	if (!pokemonGrid || !currentPagePokemons.length) return
	renderPokemonCards(sortPokemons(currentPagePokemons))
}

function renderFavoritePokemons() {
	if (!pokemonGrid || !pagination) return
	const query = activeSearchQuery.toLocaleLowerCase()
	const favorites = sortPokemons(getFavoritePokemons().filter((pokemon) => {
		const matchesQuery = !query || pokemon.name.toLocaleLowerCase().includes(query)
		const matchesType = !activeType || (pokemon.types ?? []).some((type) => normalizePokemonType(type) === activeType)
		return matchesQuery && matchesType
	}))

	setListLoading(false)
	const totalPages = Math.max(1, Math.ceil(favorites.length / DEFAULT_LIMIT))
	activeFavoritesPage = Math.min(activeFavoritesPage, totalPages)
	const startIndex = (activeFavoritesPage - 1) * DEFAULT_LIMIT
	const pageFavorites = favorites.slice(startIndex, startIndex + DEFAULT_LIMIT)
	pagination.hidden = favorites.length <= DEFAULT_LIMIT
	pagination.dataset.currentPage = String(activeFavoritesPage)
	pagination.dataset.totalPages = String(totalPages)
	if (totalPages > 1) updatePaginationMarkup(activeFavoritesPage, totalPages)
	else pagination.replaceChildren()
	if (pageFavorites.length) renderPokemonCards(pageFavorites)
	else renderEmptyState(getFavoritePokemons().length
		? "No favorite Pokémon match the current search and type filters."
		: "You have no favorite Pokémon yet. Use the star on a Pokémon card to add one here.")
	if (pokemonSummary) pokemonSummary.textContent = getPokemonSummary(pageFavorites.length, favorites.length)
	updateFavoriteControls()
}

favoritesToggle?.addEventListener("click", () => {
	activeFavoritesMode = !activeFavoritesMode
	activeFavoritesPage = 1
	favoritesToggle.setAttribute("aria-pressed", String(activeFavoritesMode))
	favoritesToggle.classList.toggle("is-active", activeFavoritesMode)
	cancelActiveListRequest()
	const favoritesField = favoritesToggle.closest(".pokemon-favorites-field")
	favoritesField?.classList.toggle("is-favorites-active", activeFavoritesMode)
	syncFavoritesCollectionToggle(activeFavoritesMode)
	pokemonSummary?.classList.toggle("is-favorites-active", activeFavoritesMode)
	if (activeFavoritesMode) {
		schedulePokemonSearch.cancel()
		loadCurrentPageThrottled.cancel()
		transitionListView(renderFavoritePokemons)
		updateListHistory()
	} else {
		transitionListView(() => loadPokemonList({ query: activeSearchQuery, type: activeType, page: 1 }))
	}
})

pokemonGrid?.addEventListener("click", (event) => {
	const button = event.target.closest("[data-favorite-toggle]")
	if (!button) return
	event.preventDefault()
	event.stopPropagation()
	const card = button.closest("[data-pokemon-card]")
	if (card) togglePokemonFavorite(getPokemonFromCard(card), card)
})

pokemonGrid?.addEventListener("pointerout", (event) => {
	const card = event.target.closest?.("[data-pokemon-card]")
	if (card && !card.contains(event.relatedTarget)) card.classList.remove("favorite-star-dismissed")
})

if (detailFavoriteToggle) {
	detailFavoriteToggle.addEventListener("click", () => {
		if (detailFavoriteActionInProgress) return
		detailFavoriteActionInProgress = true
		detailFavoriteToggle.disabled = true
		detailFavoriteToggle.setAttribute("aria-busy", "true")
		detailFavoriteToggle.classList.add("is-updating")
		togglePokemonFavorite(getPokemonFromDetails())
		window.setTimeout(() => {
			detailFavoriteActionInProgress = false
			detailFavoriteToggle.disabled = false
			detailFavoriteToggle.removeAttribute("aria-busy")
			detailFavoriteToggle.classList.remove("is-updating")
		}, 1000)
	})
}

window.addEventListener("storage", (event) => {
	if (event.key === FAVORITES_STORAGE_KEY) {
		updateFavoriteControls()
		if (activeFavoritesMode) renderFavoritePokemons()
	}
})

function startActiveListRequest() {
	activeListRequestController?.abort()

	const controller = new AbortController()
	activeListRequestController = controller

	return {
		requestId: ++activeListRequestId,
		controller,
	}
}

function cancelActiveListRequest() {
	activeListRequestController?.abort()
	activeListRequestController = null
	activeListRequestId += 1
}

function getSavedTheme() {
	try {
		const theme = window.localStorage.getItem(THEME_STORAGE_KEY)

		return theme === "light" || theme === "dark" ? theme : null
	} catch {
		return null
	}
}

function saveTheme(theme) {
	try {
		window.localStorage.setItem(THEME_STORAGE_KEY, theme)
	} catch {
		// The preference was not able to be saved.
	}
}

function getPreferredTheme() {
	const savedTheme = getSavedTheme()

	if (savedTheme === "light" || savedTheme === "dark") {
		return savedTheme
	}

	return window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light"
}

function updateThemeButton(theme) {
	if (!themeToggle) {
		return
	}

	const isDark = theme === "dark"

	themeToggle.setAttribute("aria-pressed", String(isDark))

	themeToggle.setAttribute("aria-label", isDark ? "Enable light mode" : "Enable dark mode")

	themeToggle.title = isDark ? "Enable light mode" : "Enable dark mode"
}

function applyTheme(theme, { persist = true } = {}) {
	root.classList.remove("is-theme-transitioning")
	root.dataset.theme = theme
	updateThemeButton(theme)

	if (persist) {
		saveTheme(theme)
	}
}

applyTheme(getPreferredTheme(), { persist: false })

themeToggle?.addEventListener("click", () => {
	const nextTheme = root.dataset.theme === "dark" ? "light" : "dark"

	applyTheme(nextTheme)
})

const systemTheme = window.matchMedia("(prefers-color-scheme: dark)")

systemTheme.addEventListener("change", (event) => {
	if (getSavedTheme()) {
		return
	}

	applyTheme(event.matches ? "dark" : "light", { persist: false })
})

function buildPaginationItems(currentPage, totalPages) {
	if (totalPages <= 7) {
		return Array.from({ length: totalPages }, (_, index) => index + 1)
	}

	const pages = new Set([1, totalPages, currentPage])

	if (currentPage <= 3) {
		pages.add(2)
		pages.add(3)
	} else if (currentPage >= totalPages - 2) {
		pages.add(totalPages - 2)
		pages.add(totalPages - 1)
	} else {
		pages.add(currentPage - 1)
		pages.add(currentPage + 1)
	}

	const sortedPages = [...pages].sort((a, b) => a - b)

	const items = []

	for (let index = 0; index < sortedPages.length; index++) {
		const page = sortedPages[index]
		const previousPage = sortedPages[index - 1]

		if (page > 0 && page - previousPage > 1) {
			items.push(null)
		}

		items.push(page)
	}

	return items
}

function createPaginationMarkup(currentPage, totalPages) {
	const previousPage = Math.max(1, currentPage - 1)
	const nextPage = Math.min(totalPages, currentPage + 1)
	const items = buildPaginationItems(currentPage, totalPages)

	const pageButtons = items
		.map((page) => {
			if (page === null) {
				return '<span class="pagination__ellipsis" aria-hidden="true">…</span>'
			}

			const activeClass = page === currentPage ? " pagination__button--active" : ""

			const currentAttribute = page === currentPage ? ' aria-current="page"' : ""

			return `
        <button
          class="pagination__button${activeClass}"
          type="button"
          data-page="${page}"
          ${currentAttribute}
        >
          ${page}
        </button>
      `
		})
		.join("")

	return `
    <button
      class="pagination__button pagination__button--arrow"
      type="button"
      data-page="${previousPage}"
      aria-label="Previous page"
      ${currentPage > 1 ? "" : "disabled"}
    >
      <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
        <path d="m14.5 5-7 7 7 7" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" />
      </svg>
    </button>

    <div class="pagination__list">
      ${pageButtons}
    </div>

    <button
      class="pagination__button pagination__button--arrow"
      type="button"
      data-page="${nextPage}"
      aria-label="Next page"
      ${currentPage < totalPages ? "" : "disabled"}
    >
      <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
        <path d="m9.5 5 7 7-7 7" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" />
      </svg>
    </button>
  `
}

function createCard(pokemon) {
	const article = document.createElement("article")
	article.className = "pokemon-card"
	article.dataset.pokemonCard = ""
	article.dataset.pokemonId = String(pokemon.id)
	article.dataset.pokemonName = pokemon.name
	article.dataset.pokemonImage = pokemon.image ?? ""
	article.dataset.pokemonHeight = String(pokemon.height ?? "")
	article.dataset.pokemonWeight = String(pokemon.weight ?? "")
	article.dataset.pokemonStats = JSON.stringify(pokemon.stats ?? {})

	const favoriteButton = document.createElement("button")
	favoriteButton.className = "pokemon-card__favorite"
	favoriteButton.type = "button"
	favoriteButton.dataset.favoriteToggle = ""
	favoriteButton.setAttribute("aria-pressed", "false")
	favoriteButton.setAttribute("aria-label", `Add ${pokemon.name} to favorites`)
	favoriteButton.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="m12 3 2.75 5.57 6.15.9-4.45 4.34 1.05 6.13L12 17.05l-5.5 2.89 1.05-6.13L3.1 9.47l6.15-.9L12 3Z" /></svg>'

	const link = document.createElement("a")
	link.className = "pokemon-card__link"
	link.href = `/pokemons/${pokemon.id}`

	const imageContainer = document.createElement("div")
	imageContainer.className = "pokemon-card__image-container"

	if (pokemon.image) {
		const image = document.createElement("img")
		image.className = "pokemon-card__image"
		image.src = pokemon.image
		image.alt = `${pokemon.name} image`
		image.loading = "lazy"
		imageContainer.append(image)
	}

	const content = document.createElement("div")
	content.className = "pokemon-card__content"

	const id = document.createElement("span")
	id.className = "pokemon-card__id"
	id.textContent = `#${pokemon.id}`

	const name = document.createElement("h2")
	name.className = "pokemon-card__name"
	name.textContent = pokemon.name

	const types = document.createElement("ul")
	types.className = "pokemon-card__types"
	types.setAttribute("aria-label", "Types")

	pokemon.types.forEach((type) => {
		const item = document.createElement("li")
		item.className = "pokemon-card__type"
		item.textContent = type
		types.append(item)
	})

	content.append(id, name, types)
	link.append(imageContainer, content)
	article.append(favoriteButton, link)

	return article
}

function renderSkeletons() {
	const fragment = document.createDocumentFragment()

	for (let index = 0; index < 12; index += 1) {
		const card = document.createElement("article")
		card.className = "pokemon-card pokemon-card--skeleton"
		card.setAttribute("aria-hidden", "true")

		card.innerHTML = `
      <div class="pokemon-card__link">
        <div class="skeleton pokemon-card__image-skeleton"></div>
        <div class="pokemon-card__content">
          <div class="skeleton pokemon-card__id-skeleton"></div>
          <div class="skeleton pokemon-card__name-skeleton"></div>
          <div class="pokemon-card__types">
            <div class="skeleton pokemon-card__type-skeleton"></div>
            <div class="skeleton pokemon-card__type-skeleton"></div>
          </div>
        </div>
      </div>
    `

		fragment.append(card)
	}

	pokemonGrid.replaceChildren(fragment)
}

function renderPokemonCards(pokemons) {
	const fragment = document.createDocumentFragment()

	pokemons.forEach((pokemon) => {
		fragment.append(createCard(pokemon))
	})

	pokemonGrid.replaceChildren(fragment)
	updateFavoriteControls()
}

function updatePaginationMarkup(currentPage, totalPages) {
	const activeElement = document.activeElement
	const focusedButton = activeElement?.closest?.("[data-page]")
	const shouldRestoreFocus = focusedButton && pagination.contains(focusedButton)
	const focusedPage = focusedButton?.dataset.page

	pagination.innerHTML = createPaginationMarkup(currentPage, totalPages)

	if (shouldRestoreFocus) {
		const focusTarget = focusedPage
			? pagination.querySelector(`[data-page="${focusedPage}"]:not(:disabled)`)
			: null
		const activeButton = pagination.querySelector('[aria-current="page"]')
		;(focusTarget ?? activeButton ?? pagination).focus({ preventScroll: true })
	}
}

function setListLoading(isLoading, { visual = true } = {}) {
	pokemonGrid?.classList.toggle("is-loading", isLoading && visual)
	pokemonGrid?.setAttribute("aria-busy", String(isLoading))
	pagination?.classList.toggle("is-loading", isLoading && visual)
}

function renderEmptyState(message) {
	const emptyState = document.createElement("p")
	emptyState.className = "pokemon-list__empty"
	emptyState.textContent = message
	pokemonGrid.replaceChildren(emptyState)
	pagination.hidden = true
}

function validatePokemonPageResponse(data) {
	if (
		!data ||
		!Number.isSafeInteger(data.count) ||
		data.count < 0 ||
		!Array.isArray(data.results)
	) {
		throw new Error("Backend returned an invalid Pokémon page")
	}
}

function createTypeIcon(type) {
	const namespace = "http://www.w3.org/2000/svg"
	const svg = document.createElementNS(namespace, "svg")
	svg.setAttribute("viewBox", "0 0 24 24")
	svg.setAttribute("fill", "none")
	svg.setAttribute("stroke", "currentColor")
	svg.setAttribute("stroke-width", "1.7")
	svg.setAttribute("stroke-linecap", "round")
	svg.setAttribute("stroke-linejoin", "round")
	svg.setAttribute("aria-hidden", "true")
	svg.setAttribute("focusable", "false")
	svg.style.color = POKEMON_TYPE_COLORS[type] ?? POKEMON_TYPE_COLORS.unknown

	for (const pathData of getTypeIconPaths(type)) {
		const path = document.createElementNS(namespace, "path")
		path.setAttribute("d", pathData)
		svg.append(path)
	}

	return svg
}

const typeFilter = document.querySelector("[data-type-filter]")
const typeFilterTrigger = typeFilter?.querySelector("[data-type-filter-trigger]")
const typeFilterOptions = typeFilter?.querySelector("[data-type-options]")
const selectedTypeIcon = typeFilter?.querySelector("[data-type-selected-icon]")
const selectedTypeLabel = typeFilter?.querySelector("[data-type-selected-label]")
let availablePokemonTypes = []

function setTypeFilterSelection(type) {
	const selection = getPokemonTypeSelection(type, availablePokemonTypes)

	if (selectedTypeLabel) selectedTypeLabel.textContent = selection.label

	if (selectedTypeIcon) {
		selectedTypeIcon.replaceChildren(createTypeIcon(selection.iconType))
	}

	typeFilterOptions?.querySelectorAll("[data-type-option]").forEach((option) => {
		const isSelected =
			normalizePokemonType(option.dataset.typeOption) === selection.type ||
			(!selection.type && option.dataset.typeOption === "all")

		option.classList.toggle("is-selected", isSelected)
		option.setAttribute("aria-selected", String(isSelected))
	})
}

function closeTypeFilter({ restoreFocus = false } = {}) {
	if (!typeFilterOptions || !typeFilterTrigger) return

	typeFilterOptions.hidden = true
	typeFilterTrigger.setAttribute("aria-expanded", "false")

	if (restoreFocus) typeFilterTrigger.focus()
}

function openTypeFilter({ focusOption = false } = {}) {
	if (!typeFilterOptions || !typeFilterTrigger) return

	typeFilterOptions.hidden = false
	typeFilterTrigger.setAttribute("aria-expanded", "true")

	if (focusOption) {
		const selected = typeFilterOptions.querySelector('[aria-selected="true"]')
		;(selected ?? typeFilterOptions.querySelector("[data-type-option]"))?.focus()
	}
}

function renderTypeFilterOptions(types) {
	if (!typeFilterOptions) return

	const fragment = document.createDocumentFragment()
	const allOption = document.createElement("button")
	allOption.className = "pokemon-type-filter__option"
	allOption.type = "button"
	allOption.setAttribute("role", "option")
	allOption.dataset.typeOption = "all"
	allOption.innerHTML =
		'<span class="pokemon-type-filter__option-icon" aria-hidden="true"></span><span>All types</span>'
	allOption.querySelector(".pokemon-type-filter__option-icon").append(createTypeIcon("all"))
	fragment.append(allOption)

	for (const { name } of types) {
		const option = document.createElement("button")
		const icon = document.createElement("span")
		const label = document.createElement("span")

		option.className = "pokemon-type-filter__option"
		option.type = "button"
		option.setAttribute("role", "option")
		option.dataset.typeOption = name

		icon.className = "pokemon-type-filter__option-icon"
		icon.setAttribute("aria-hidden", "true")
		icon.append(createTypeIcon(name))

		label.textContent = name.charAt(0).toUpperCase() + name.slice(1)
		option.append(icon, label)
		fragment.append(option)
	}

	typeFilterOptions.replaceChildren(fragment)
	setTypeFilterSelection(activeType)
}

async function loadPokemonTypes() {
	if (!typeFilterOptions) return

	try {
		const response = await fetch("/api/types", {
			headers: { Accept: "application/json" },
		})

		if (!response.ok) throw new Error(`Pokémon types request failed with status ${response.status}`)

		const contentType = response.headers.get("content-type") ?? ""
		if (!contentType.toLowerCase().includes("application/json")) {
			throw new Error("Backend returned a non-JSON Pokémon types response")
		}

		const data = await response.json()
		if (
			!data ||
			!Array.isArray(data.results) ||
			!data.results.every((type) => typeof type?.name === "string")
		) {
			throw new Error("Backend returned an invalid Pokémon types response")
		}

		availablePokemonTypes = data.results
		renderTypeFilterOptions(availablePokemonTypes)
	} catch (error) {
		console.error("Could not load Pokémon types", error)
	}
}

async function loadPokemonList({
	query = activeSearchQuery,
	type = activeType,
	page = 1,
	updateHistory = true,
	preserveContent = false,
} = {}) {
	if (!pokemonGrid || !pagination) return
	if (!Number.isInteger(page) || page < 1) return

	const normalizedQuery = query.trim()
	const normalizedType = normalizePokemonType(type)

	if (normalizedQuery.length > 100) return

	if (activeFavoritesMode) {
		activeSearchQuery = normalizedQuery
		activeType = normalizedType
		activeFavoritesPage = 1
		renderFavoritePokemons()
		if (updateHistory) updateListHistory()
		return
	}

	const { requestId, controller } = startActiveListRequest()
	pagination.hidden = true
	setListLoading(true, { visual: !preserveContent })
	if (!preserveContent) renderSkeletons()

	try {
		const url = buildPokemonListUrl({
			query: normalizedQuery,
			type: normalizedType,
			page,
			limit: DEFAULT_LIMIT,
		})
		const response = await fetch(url, {
			headers: { Accept: "application/json" },
			signal: controller.signal,
		})

		if (!response.ok) {
			throw new Error(`Pokémon request failed with status ${response.status}`)
		}

		const contentType = response.headers.get("content-type") ?? ""
		if (!contentType.toLowerCase().includes("application/json")) {
			throw new Error("Backend returned a non-JSON response")
		}

		const data = await response.json()
		if (requestId !== activeListRequestId) return
		validatePokemonPageResponse(data)

		const totalPages = Math.ceil(data.count / DEFAULT_LIMIT)

		if (totalPages > 0 && page > totalPages) {
			return await loadPokemonList({
				query: normalizedQuery,
				type: normalizedType,
				page: totalPages,
				updateHistory,
			})
		}

		if (data.count === 0 || data.results.length === 0) {
			currentPagePokemons = []
			let message = "No Pokémon available at the moment."

			if (normalizedQuery && normalizedType) {
				message = `No ${normalizedType}-type Pokémon found for "${normalizedQuery}".`
			} else if (normalizedType) {
				message = `No Pokémon found for type "${normalizedType}".`
			} else if (normalizedQuery) {
				message = `No Pokémon found for "${normalizedQuery}".`
			}

			renderEmptyState(message)
		} else {
			currentPagePokemons = data.results
			renderPokemonCards(sortPokemons(currentPagePokemons))
			pagination.hidden = totalPages <= 1
			pagination.dataset.currentPage = String(page)
			pagination.dataset.totalPages = String(totalPages)
			if (totalPages > 1) updatePaginationMarkup(page, totalPages)
			else pagination.replaceChildren()
		}

		if (pokemonSummary) {
			pokemonSummary.textContent = getPokemonSummary(data.results.length, data.count)
		}

		activeSearchQuery = normalizedQuery
		activeType = normalizedType

		if (updateHistory) {
			const params = new URLSearchParams()
			if (normalizedQuery) params.set("q", normalizedQuery)
			if (normalizedType) params.set("type", normalizedType)
			if (page > 1) params.set("page", String(page))
			if (activeSort !== DEFAULT_SORT) params.set("sort", activeSort)
			window.history.pushState({ page, query: normalizedQuery, type: normalizedType, favorites: false, sort: activeSort }, "", params.size ? `/?${params.toString()}` : "/")
		}
	} catch (error) {
		if (requestId !== activeListRequestId || error.name === "AbortError") return

		const errorCard = document.createElement("div")
		errorCard.className = "pokemon-list__error"
		errorCard.textContent = "Could not load Pokémon. Try again."
		pokemonGrid.replaceChildren(errorCard)
		console.error(error)
	} finally {
		if (requestId === activeListRequestId) {
			activeListRequestController = null
			setListLoading(false)
		}
	}
}

const schedulePokemonSearch = debounce(
	(query, type) => loadPokemonList({ query, type, page: 1, preserveContent: true }),
	SEARCH_DEBOUNCE_MS,
)
const loadCurrentPageThrottled = throttle(
	(page) => loadPokemonList({ query: activeSearchQuery, type: activeType, page }),
	PAGINATION_THROTTLE_MS,
	{ trailing: true },
)

if (favoritesToggle) {
	favoritesToggle.setAttribute("aria-pressed", String(activeFavoritesMode))
	favoritesToggle.classList.toggle("is-active", activeFavoritesMode)
	favoritesToggle.closest(".pokemon-favorites-field")?.classList.toggle("is-favorites-active", activeFavoritesMode)
	syncFavoritesCollectionToggle(activeFavoritesMode)
	pokemonSummary?.classList.toggle("is-favorites-active", activeFavoritesMode)
}
updateFavoriteControls()

const pokemonSort = document.querySelector("[data-pokemon-sort]")
const sortFilter = document.querySelector("[data-sort-filter]")
const sortTrigger = sortFilter?.querySelector("[data-sort-trigger]")
const sortOptions = sortFilter?.querySelector("[data-sort-options]")
const sortSelectedLabel = sortFilter?.querySelector("[data-sort-selected-label]")
const sortSelectedIcon = sortFilter?.querySelector("[data-sort-selected-icon]")

function createSortIcon(value) {
	const ns = "http://www.w3.org/2000/svg"
	const svg = document.createElementNS(ns, "svg")
	svg.setAttribute("viewBox", "0 0 24 24")
	svg.setAttribute("fill", "none")
	svg.setAttribute("stroke", "currentColor")
	svg.setAttribute("stroke-width", "1.7")
	svg.setAttribute("stroke-linecap", "round")
	svg.setAttribute("stroke-linejoin", "round")
	const key = value.split("-")[0]
	const paths = {
		id: ["M4 7h16M7 12h10m-7 5h4", "m17 4 3 3-3 3"],
		name: ["M4 19V5l8 10V5m4 14V5h4"],
		height: ["M12 3v18m-4-4 4 4 4-4M5 7h4M15 7h4"],
		weight: ["M5 20h14l-1.5-11h-11L5 20Z", "M9 9a3 3 0 0 1 6 0"],
		hp: ["M12 21s-8-4.5-8-11a4.5 4.5 0 0 1 8-2 4.5 4.5 0 0 1 8 2c0 6.5-8 11-8 11Z"],
		attack: ["m13 2-3 8h7l-6 12 1-9H5l8-11Z"],
		defense: ["M12 22s8-4 8-11V5l-8-3-8 3v6c0 7 8 11 8 11Z"],
		"special": ["M12 2l2.2 6.8L21 11l-6.8 2.2L12 20l-2.2-6.8L3 11l6.8-2.2L12 2Z"],
		speed: ["M3 12h12m-4-4 4 4-4 4M7 6h5M7 18h5"],
	}
	for (const d of paths[key] ?? paths.special) {
		const path = document.createElementNS(ns, "path")
		path.setAttribute("d", d)
		svg.append(path)
	}
	return svg
}

function updateSortDropdown() {
	if (!pokemonSort || !sortSelectedLabel || !sortSelectedIcon) return
	const selected = pokemonSort.selectedOptions[0]
	sortSelectedLabel.textContent = selected?.textContent ?? "Pokédex number (ascending)"
	sortSelectedIcon.replaceChildren(createSortIcon(pokemonSort.value))
	sortOptions?.querySelectorAll("[data-sort-option]").forEach((option) => {
		const active = option.dataset.sortOption === pokemonSort.value
		option.classList.toggle("is-selected", active)
		option.setAttribute("aria-selected", String(active))
	})
}

function closeSortDropdown({ restoreFocus = false } = {}) {
	if (!sortOptions || !sortTrigger) return
	sortOptions.hidden = true
	sortTrigger.setAttribute("aria-expanded", "false")
	if (restoreFocus) sortTrigger.focus()
}

if (pokemonSort && sortOptions) {
	const fragment = document.createDocumentFragment()
	for (const option of pokemonSort.options) {
		const button = document.createElement("button")
		const icon = document.createElement("span")
		const label = document.createElement("span")
		button.type = "button"
		button.className = "pokemon-type-filter__option pokemon-sort__option"
		button.dataset.sortOption = option.value
		button.setAttribute("role", "option")
		icon.className = "pokemon-type-filter__option-icon pokemon-sort__option-icon"
		icon.append(createSortIcon(option.value))
		label.textContent = option.textContent
		button.append(icon, label)
		fragment.append(button)
	}
	sortOptions.replaceChildren(fragment)
	updateSortDropdown()
	sortTrigger?.addEventListener("click", () => {
		const expanded = sortTrigger.getAttribute("aria-expanded") === "true"
		sortOptions.hidden = expanded
		sortTrigger.setAttribute("aria-expanded", String(!expanded))
	})
	sortOptions.addEventListener("click", (event) => {
		const option = event.target.closest("[data-sort-option]")
		if (!option) return
		pokemonSort.value = option.dataset.sortOption
		pokemonSort.dispatchEvent(new Event("change", { bubbles: true }))
		updateSortDropdown()
		closeSortDropdown({ restoreFocus: true })
	})
	sortOptions.addEventListener("keydown", (event) => {
		if (event.key === "Escape") { event.preventDefault(); closeSortDropdown({ restoreFocus: true }) }
	})
	document.addEventListener("pointerdown", (event) => {
		if (sortFilter && !sortFilter.contains(event.target)) closeSortDropdown()
	})
}
if (pokemonSort) {
	const validSort = [...pokemonSort.options].some((option) => option.value === activeSort)
	if (!validSort) activeSort = DEFAULT_SORT
	pokemonSort.value = activeSort
	if (activeSort !== DEFAULT_SORT && !activeFavoritesMode) renderSortedCurrentPage()
	pokemonSort.addEventListener("change", () => {
		activeSort = pokemonSort.value
		updateSortDropdown()
		updateSortHistory()
		if (activeFavoritesMode) renderFavoritePokemons()
		else renderSortedCurrentPage()
	})
}

if (pokemonSearch) {
	pokemonSearch.value = activeSearchQuery
	pokemonSearch.addEventListener("input", (event) => {
		activeSearchQuery = event.currentTarget.value.trim()
		schedulePokemonSearch.cancel()
		loadCurrentPageThrottled.cancel()
		cancelActiveListRequest()
		if (pagination) pagination.hidden = true
		setListLoading(false)
		schedulePokemonSearch(activeSearchQuery, activeType)
	})
}

pokemonSearch?.form?.addEventListener("submit", (event) => {
	event.preventDefault()
})

typeFilterTrigger?.addEventListener("click", () => {
	const isExpanded = typeFilterTrigger.getAttribute("aria-expanded") === "true"
	if (isExpanded) closeTypeFilter()
	else openTypeFilter()
})

typeFilterTrigger?.addEventListener("keydown", (event) => {
	if (event.key === "ArrowDown" || event.key === "Enter" || event.key === " ") {
		event.preventDefault()
		openTypeFilter({ focusOption: true })
	}
})

typeFilterOptions?.addEventListener("click", (event) => {
	const option = event.target.closest("[data-type-option]")
	if (!option) return

	const selectedType = normalizePokemonType(option.dataset.typeOption)
	activeType = selectedType
	setTypeFilterSelection(activeType)
	closeTypeFilter({ restoreFocus: true })

	schedulePokemonSearch.cancel()
	loadCurrentPageThrottled.cancel()
	cancelActiveListRequest()
	loadPokemonList({ query: activeSearchQuery, type: activeType, page: 1 })
})

typeFilterOptions?.addEventListener("keydown", (event) => {
	const options = [...typeFilterOptions.querySelectorAll("[data-type-option]")]
	const currentIndex = options.indexOf(document.activeElement)
	const nextIndex = getNextTypeOptionIndex(currentIndex, options.length, event.key)

	if (event.key === "Escape") {
		event.preventDefault()
		closeTypeFilter({ restoreFocus: true })
		return
	} else if (nextIndex === currentIndex) {
		return
	}

	event.preventDefault()
	options[nextIndex]?.focus()
})

document.addEventListener("pointerdown", (event) => {
	if (typeFilter && !typeFilter.contains(event.target)) closeTypeFilter()
})

document.addEventListener("keydown", (event) => {
	if (event.key === "Escape" && typeFilterTrigger?.getAttribute("aria-expanded") === "true") {
		closeTypeFilter({ restoreFocus: true })
	}
})

pagination?.addEventListener("click", (event) => {
	const button = event.target.closest("[data-page]")

	if (!button || button.disabled || pagination.classList.contains("is-loading")) {
		return
	}

	const page = Number(button.dataset.page)

	if (Number.isInteger(page) && page !== Number(pagination.dataset.currentPage)) {
		window.scrollTo({ top: 0, behavior: "smooth" })
		if (activeFavoritesMode) {
			activeFavoritesPage = page
			renderFavoritePokemons()
			updateListHistory()
		} else {
			loadCurrentPageThrottled(page)
		}
	}
})

window.addEventListener("popstate", () => {
	schedulePokemonSearch.cancel()
	loadCurrentPageThrottled.cancel()

	const params = new URLSearchParams(window.location.search)
	activeSearchQuery = (params.get("q") ?? "").trim()
	activeType = normalizePokemonType(params.get("type") ?? "")
	activeFavoritesMode = params.get("favorites") === "1"
	activeFavoritesPage = Math.max(1, Number.parseInt(params.get("page") || "1", 10) || 1)
	activeSort = params.get("sort") || DEFAULT_SORT
	if (pokemonSort) { pokemonSort.value = activeSort; updateSortDropdown() }
	favoritesToggle?.setAttribute("aria-pressed", String(activeFavoritesMode))
	favoritesToggle?.classList.toggle("is-active", activeFavoritesMode)
	favoritesToggle?.closest(".pokemon-favorites-field")?.classList.toggle("is-favorites-active", activeFavoritesMode)
	syncFavoritesCollectionToggle(activeFavoritesMode)
	pokemonSummary?.classList.toggle("is-favorites-active", activeFavoritesMode)

	if (pokemonSearch) pokemonSearch.value = activeSearchQuery
	setTypeFilterSelection(activeType)

	const requestedPage = Number(params.get("page") || "1")
	const page = Number.isInteger(requestedPage) && requestedPage > 0 ? requestedPage : 1

	cancelActiveListRequest()
	if (activeFavoritesMode) {
		renderFavoritePokemons()
		return
	}
	loadPokemonList({
		query: activeSearchQuery,
		type: activeType,
		page,
		updateHistory: false,
	})
})

loadPokemonTypes().then(() => {
	setTypeFilterSelection(activeType)

	if (activeFavoritesMode) {
		renderFavoritePokemons()
	} else if (activeSearchQuery || activeType) {
		loadPokemonList({
			query: activeSearchQuery,
			type: activeType,
			page: Number(initialSearchParams.get("page") || "1"),
			updateHistory: false,
		})
	}
})
