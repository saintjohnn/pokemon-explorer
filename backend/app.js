import express from "express"
import helmet from "helmet"
import { env } from "./config/env.js"
import errorHandler from "./src/middlewares/app-error.handler.js"
import internalServerErrorHandler from "./src/middlewares/internal-server-error.handler.js"
import { pokemonRateLimiter } from "./src/middlewares/rate-limit.middleware.js"
import pokemonRouter from "./src/routes/pokemon.routes.js"

const app = express()

app.disable("x-powered-by")

app.set("trust proxy", env.trustProxyHops)

app.use(
	helmet({
		contentSecurityPolicy: false,
	}),
)

app.use(express.json({ limit: "10kb", strict: true }))

app.get("/health", (_, res) => res.status(200).json({ status: "ok" }))

app.use("/pokemons", pokemonRateLimiter, pokemonRouter)

app.use((_, res) => {
	return res.status(404).json({
		message: "Route not found",
	})
})

app.use(errorHandler)

app.use(internalServerErrorHandler)

export default app
