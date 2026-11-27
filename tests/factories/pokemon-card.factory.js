export default function makePokemonCard(overrides = {}) {
	return {
		id: 1,
		name: "bulbasaur",
		types: ["grass", "poison"],
		image: "https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/1.png",
		height: 7,
		weight: 69,
		stats: {
			hp: 45,
			attack: 49,
			defense: 49,
			"special-attack": 65,
			"special-defense": 65,
			speed: 45,
		},
		...overrides,
	}
}
