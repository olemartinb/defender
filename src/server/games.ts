// Every game a room can play, in the order the lobby lists them.
import { DEFENDER } from "./defender";
import { IMPOSTOR_GAME } from "./impostor";
import { LIKELY_GAME } from "./likely";
import type { GameDef } from "./room";

export const GAMES: GameDef[] = [DEFENDER, IMPOSTOR_GAME, LIKELY_GAME];
