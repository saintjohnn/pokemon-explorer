import path from "node:path"
import express from "express"
import { engine } from "express-handlebars"
import helmet from "helmet"
import { env } from "./config/env.js"
import pokemonRouter from "./routes/pokemon.routes.js"
import { rootDir } from "./utils/path.js"

const app = express()

app.disable("x-powered-by")
app.set("trust proxy", env.trustProxyHops)

app.use(
	helmet({
		contentSecurityPolicy: {
			directives: {
				imgSrc: ["'self'", "data:", "https://raw.githubusercontent.com"],
			},
		},
	}),
)

app.engine(
	"handlebars",
	engine({
		defaultLayout: "main",
		helpers: {
			eq: (left, right) => left === right,
			json: (value) => JSON.stringify(value ?? {}),
		},
	}),
)

app.set("view engine", "handlebars")

app.set("views", path.join(rootDir, "views"))

app.use(
	express.static(path.join(rootDir, "public"), {
		maxAge: "1d",
		etag: true,
		lastModified: true,
		immutable: false,
	}),
)

app.get("/health", (_, res) => res.status(200).json({ status: "ok" }))

app.use("/", pokemonRouter)

app.use((_, res) => {
	return res.status(404).render("not-found", {
		title: "Page not found | Pokédex",
	})
})

app.use((err, req, res, _next) => {
	console.error(err)

	const statusCode = err.statusCode ?? (err.name === "TimeoutError" ? 504 : 500)

	if (req.path.startsWith("/api/")) {
		if (statusCode < 500 && err.body && typeof err.body === "object") {
			return res.status(statusCode).json(err.body)
		}

		return res.status(statusCode).json({
			message:
				statusCode === 504
					? "Backend request timed out"
					: statusCode >= 500
						? "Unable to process request"
						: err.message,
		})
	}

	return res.status(statusCode).send("Internal Server Error")
})

export default app
