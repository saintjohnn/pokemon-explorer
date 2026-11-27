import { z } from "zod"
import { MAX_POKEMON_LIMIT, MAX_POKEMON_OFFSET, queryInteger } from "./pagination.schema.js"

export const pokemonSearchQuerySchema = z.object({
	q: z.string().trim().min(1).max(100),
	limit: queryInteger(50, 1, MAX_POKEMON_LIMIT),
	offset: queryInteger(0, 0, MAX_POKEMON_OFFSET),
})

export const pokemonTypeSearchQuerySchema = z.object({
	q: z
		.string()
		.trim()
		.max(100)
		.optional()
		.transform((value) => value ?? ""),
	limit: queryInteger(50, 1, MAX_POKEMON_LIMIT),
	offset: queryInteger(0, 0, MAX_POKEMON_OFFSET),
})

export const pokemonTypeParamsSchema = z.object({
	type: z.string().regex(/^[a-z-]+$/),
})
