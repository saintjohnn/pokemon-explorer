import { z } from "zod"
import { isAllowedPokeApiUrl } from "../utils/pokeapi-url.js"

const positiveInt = z.number().int().positive()
const nonNegativeInt = z.number().int().nonnegative()
const nonEmptyString = z.string().trim().min(1)
const httpUrlSchema = z.httpUrl()

const pokeApiUrlSchema = httpUrlSchema.refine(isAllowedPokeApiUrl, {
	message: "Invalid PokeAPI URL",
})

const typeSchema = z.object({
	type: z.object({
		name: nonEmptyString,
	}),
})

const abilitySchema = z.object({
	ability: z.object({
		name: nonEmptyString,
	}),
})

const statSchema = z.object({
	base_stat: nonNegativeInt,
	stat: z.object({
		name: nonEmptyString,
	}),
})

const spriteSchema = z.object({
	front_default: httpUrlSchema.nullable(),
})

export const pokemonCardSchema = z.object({
	id: positiveInt,
	name: nonEmptyString,
	types: z.array(nonEmptyString).min(1),
	image: httpUrlSchema.nullable(),
	height: nonNegativeInt,
	weight: nonNegativeInt,
	stats: z.record(z.string(), nonNegativeInt).refine((stats) => Object.keys(stats).length > 0, {
		message: "Stats must contain at least one entry",
	}),
})

export const pokemonDetailsSchema = pokemonCardSchema.extend({
	description: nonEmptyString,
	height: nonNegativeInt,
	weight: nonNegativeInt,
	abilities: z.array(nonEmptyString).min(1),
	stats: z.record(z.string(), nonNegativeInt).refine((stats) => Object.keys(stats).length > 0, {
		message: "Stats must contain at least one entry",
	}),
})

export const pokemonResultSchema = z.object({
	count: positiveInt,
	results: z.array(
		z.object({
			url: pokeApiUrlSchema,
		}),
	),
})

export const pokemonSearchResultSchema = z.object({
	count: positiveInt,
	results: z.array(
		z.object({
			name: nonEmptyString,
			url: pokeApiUrlSchema,
		}),
	),
})

export const pokemonResponseSchema = z.object({
	id: positiveInt,
	name: nonEmptyString,
	species: z.object({
		url: pokeApiUrlSchema,
	}),
	types: z.array(typeSchema).min(1),
	sprites: spriteSchema,
	height: nonNegativeInt,
	weight: nonNegativeInt,
	abilities: z.array(abilitySchema).min(1),
	stats: z.array(statSchema).min(1),
})

export const pokemonSpeciesResponseSchema = z.object({
	flavor_text_entries: z.array(
		z.object({
			flavor_text: nonEmptyString,
			language: z.object({
				name: nonEmptyString,
			}),
		}),
	),
})

export const pokeApiPokemonCardResponseSchema = z.object({
	id: positiveInt,
	name: nonEmptyString,
	types: z.array(typeSchema).min(1),
	sprites: spriteSchema,
	height: nonNegativeInt,
	weight: nonNegativeInt,
	stats: z.array(statSchema).min(1),
})

export const pokemonTypeListSchema = z.object({
	count: positiveInt,
	results: z.array(
		z.object({
			name: nonEmptyString,
			url: pokeApiUrlSchema,
		}),
	),
})

export const pokemonTypeResponseSchema = z.object({
	pokemon: z.array(
		z.object({
			pokemon: z.object({
				name: nonEmptyString,
				url: pokeApiUrlSchema,
			}),
		}),
	),
})
