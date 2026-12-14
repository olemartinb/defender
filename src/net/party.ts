// What the room tells screens and phones outside Defender's own snapshots and statuses.
// Text games describe what to show instead of shipping their own page code: the shared
// screen gets a Stage, each player a private Card. Adding a game is then mostly server
// logic.

export type Lang = "en" | "no";

export interface GameInfo {
	id: string;
	name: string;
	blurb: string;
	min: number;
	max: number;
}

export interface Member {
	id: string;
	name: string;
	color: number;
	phone: boolean;
	plays: boolean;
}

// to the screens while the room is in its lobby
export interface LobbyView {
	t: "lobby";
	members: Member[];
	game: string;
	games: GameInfo[];
	lang: Lang;
}

export interface Choice {
	id: string;
	label: string;
	sub?: string;
	on?: boolean; // picked
	off?: boolean; // not available
	color?: number;
}

// a player's own screen: the secret word, what to vote for, a text box
export interface Card {
	t: "card";
	title?: string;
	big?: string;
	text?: string;
	color?: number;
	choices?: Choice[];
	input?: { id: string; placeholder: string; max: number };
	wait?: string;
}

export interface StagePlayer {
	name: string;
	color: number;
	note?: string; // a clue, a guess
	done?: boolean; // has voted, has answered
	score?: number;
	mark?: string; // a short badge: "Impostor", "+2"
	dim?: boolean;
}

// the shared screen in a text game
export interface Stage {
	t: "stage";
	game: string;
	title: string;
	sub?: string;
	big?: string;
	timer?: number; // seconds left when sent
	players?: StagePlayer[];
	bars?: { label: string; value: number; color?: number; mark?: string }[];
	actions?: Choice[]; // buttons on the screen: next round, back to the lobby
}

// player -> room, besides Defender's own messages
export type PartyMsg = { t: "pick"; id: string } | { t: "text"; id: string; value: string };
