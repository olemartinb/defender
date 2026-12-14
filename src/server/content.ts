// Words and questions for the party games, in English and Norwegian (bokmål).
// Kept family-friendly so the games work at a family dinner and an office party alike.
import type { Lang } from "../net/party";

export interface Category {
	name: string;
	words: string[];
}

export const IMPOSTOR: Record<Lang, Category[]> = {
	en: [
		{ name: "Food", words: ["Pizza", "Sushi", "Pancakes", "Tacos", "Lasagna", "Burger", "Ice cream", "Porridge", "Waffles", "Hot dog", "Salad", "Popcorn"] },
		{ name: "Animals", words: ["Penguin", "Giraffe", "Octopus", "Hedgehog", "Elephant", "Shark", "Owl", "Kangaroo", "Moose", "Snail", "Parrot", "Polar bear"] },
		{ name: "Places", words: ["Airport", "Hospital", "Beach", "Library", "Gym", "Cinema", "Supermarket", "Church", "Zoo", "Ski resort", "Prison", "Campsite"] },
		{ name: "Jobs", words: ["Dentist", "Pilot", "Firefighter", "Teacher", "Chef", "Plumber", "Astronaut", "Hairdresser", "Farmer", "Lawyer", "Magician", "Lifeguard"] },
		{ name: "Sports", words: ["Football", "Skiing", "Tennis", "Golf", "Boxing", "Swimming", "Handball", "Curling", "Surfing", "Ice hockey", "Bowling", "Climbing"] },
		{ name: "Around the house", words: ["Toaster", "Sofa", "Bathtub", "Fridge", "Vacuum cleaner", "Pillow", "Doorbell", "Lamp", "Washing machine", "Mirror", "Stairs", "Remote control"] },
		{ name: "Things you pack for a trip", words: ["Passport", "Sunscreen", "Toothbrush", "Charger", "Swimsuit", "Umbrella", "Headphones", "Snacks", "Map", "Sunglasses", "Camera", "Pyjamas"] },
		{ name: "At a party", words: ["Balloons", "Cake", "Karaoke", "Confetti", "Dance floor", "Candles", "Presents", "Playlist", "Party hat", "Fireworks", "Punch", "Photo booth"] },
	],
	no: [
		{ name: "Mat", words: ["Pizza", "Taco", "Pannekaker", "Fiskeboller", "Lasagne", "Hamburger", "Iskrem", "Grøt", "Vafler", "Pølse i lompe", "Brunost", "Pinnekjøtt"] },
		{ name: "Dyr", words: ["Pingvin", "Sjiraff", "Blekksprut", "Pinnsvin", "Elefant", "Hai", "Ugle", "Kenguru", "Elg", "Snegle", "Papegøye", "Isbjørn"] },
		{ name: "Steder", words: ["Flyplass", "Sykehus", "Strand", "Bibliotek", "Treningssenter", "Kino", "Butikk", "Kirke", "Dyrepark", "Skisenter", "Fengsel", "Hytte"] },
		{ name: "Yrker", words: ["Tannlege", "Pilot", "Brannkonstabel", "Lærer", "Kokk", "Rørlegger", "Astronaut", "Frisør", "Bonde", "Advokat", "Tryllekunstner", "Livredder"] },
		{ name: "Sport", words: ["Fotball", "Langrenn", "Tennis", "Golf", "Boksing", "Svømming", "Håndball", "Curling", "Surfing", "Ishockey", "Bowling", "Skiskyting"] },
		{ name: "I huset", words: ["Brødrister", "Sofa", "Badekar", "Kjøleskap", "Støvsuger", "Pute", "Ringeklokke", "Lampe", "Vaskemaskin", "Speil", "Trapp", "Fjernkontroll"] },
		{ name: "I Norge", words: ["Preikestolen", "Lofoten", "Nordkapp", "Bryggen", "Holmenkollen", "Geirangerfjorden", "Trolltunga", "Vigelandsparken", "Atlanterhavsveien", "Svalbard", "Nidarosdomen", "Operahuset"] },
		{ name: "På fest", words: ["Ballonger", "Kake", "Karaoke", "Konfetti", "Dansegulv", "Stearinlys", "Gaver", "Spilleliste", "Festhatt", "Fyrverkeri", "Bowle", "Fotoboks"] },
	],
};

// "Who's most likely to …"
export const LIKELY: Record<Lang, string[]> = {
	en: [
		"survive a zombie apocalypse?", "become famous?", "forget their own birthday?", "get lost in their own town?", "win a reality show?",
		"cry at a movie?", "eat something off the floor?", "laugh at the wrong moment?", "become a millionaire?", "move to another country?",
		"talk their way out of a parking ticket?", "fall asleep at a party?", "adopt ten cats?", "run a marathon?", "write a book?",
		"be late to their own wedding?", "lose their phone today?", "start a band?", "know all the lyrics?", "send a message to the wrong person?",
		"win an eating contest?", "go viral online?", "be the first to dance?", "get a tattoo on holiday?", "become the boss?",
		"have a secret talent?", "plan the perfect surprise party?", "cook something amazing from leftovers?", "go camping in winter?", "say yes to everything?",
		"spend all their money on snacks?", "laugh until they cry?", "remember everyone's name?", "start a conversation with a stranger?", "be a spy?",
		"get stuck in a lift?", "win the lottery and keep it secret?", "climb a mountain?", "binge a whole series in one night?", "bring the best snacks?",
	],
	no: [
		"overleve en zombieapokalypse?", "bli kjent?", "glemme sin egen bursdag?", "gå seg vill i sin egen by?", "vinne et realityprogram?",
		"gråte av en film?", "spise noe som har ligget på gulvet?", "le på feil tidspunkt?", "bli millionær?", "flytte til et annet land?",
		"snakke seg ut av en parkeringsbot?", "sovne på en fest?", "adoptere ti katter?", "løpe et maraton?", "skrive en bok?",
		"komme for sent til sitt eget bryllup?", "miste telefonen i dag?", "starte et band?", "kunne hele teksten?", "sende en melding til feil person?",
		"vinne en spisekonkurranse?", "gå viralt på nett?", "være først ut på dansegulvet?", "ta en tatovering på ferie?", "bli sjefen?",
		"ha et hemmelig talent?", "planlegge den perfekte overraskelsesfesten?", "lage noe nydelig av rester?", "telte om vinteren?", "si ja til alt?",
		"bruke alle pengene på godteri?", "le til de gråter?", "huske navnet til alle?", "starte en samtale med en fremmed?", "være spion?",
		"sette seg fast i en heis?", "vinne i Lotto og holde det hemmelig?", "bestige et fjell?", "se en hel serie på én natt?", "ta med den beste snacksen?",
	],
};

// shuffle a copy, with the room's random numbers
export function shuffled<T>(list: T[], rand: () => number): T[] {
	const a = list.slice();
	for (let i = a.length - 1; i > 0; i--) {
		const j = Math.floor(rand() * (i + 1));
		[a[i], a[j]] = [a[j], a[i]];
	}
	return a;
}
