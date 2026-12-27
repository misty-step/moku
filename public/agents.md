# Moku personal API

Read-only access to one Moku player's Go rank, game history and KataGo
analysis, for the agent they choose to share it with. Nothing here can play a
move, change a game or touch an account.

- Base URL: `https://moku.mistystep.io/api/v1`
- Every response is JSON. Every request is a `GET`.
- `GET /api/v1` (no key needed) returns this list of endpoints as JSON.

## Get a key

In Moku, open **Account**, sign in, then **Personal API keys → Create key**.
Name the key and choose what it may read:

| Scope      | Lets the key read                                  |
| ---------- | -------------------------------------------------- |
| `profile`  | `/me`: email, rank and game counts                 |
| `games`    | `/games` and `/games/{id}`: history, moves and SGF |
| `analysis` | the KataGo `analysis` block inside `/games/{id}`   |

Select `games` to enable `analysis`. Copy the key and instructions
separately or together. The instructions cover only the endpoints you selected.
Share the key only with an agent you trust.

The key is shown once. Revoke it from the same screen at any time; a revoked
key stops working immediately.

## Authenticate

Send the key as a bearer token on every request:

```sh
curl https://moku.mistystep.io/api/v1/me \
  -H "Authorization: Bearer moku_YOUR_KEY"
```

Each key may make 120 requests a minute.

## Endpoints

### `GET /api/v1/me`

Who the player is and where they stand. Needs `profile`.

```json
{
  "id": "Zk3…",
  "name": null,
  "email": "player@example.com",
  "member_since": "2026-12-19T07:00:00.000Z",
  "rank": {
    "label": "18 kyu",
    "settled": false,
    "ranked_games": 3,
    "wins": 2,
    "losses": 1
  },
  "games": {
    "total": 5,
    "finished": 4,
    "in_progress": 1,
    "against_moku": 4,
    "with_friends": 1,
    "by_board_size": { "9": 4, "13": 1, "19": 0 }
  }
}
```

`email` is `null` for an account made with a passkey alone. `rank` is `null`
until the player sets a starting estimate or finishes a ranked game.
Ranked wins and losses count from the most recent placement. Earlier games
remain in history with their original rank changes. Ranks run from
30 kyu (weakest) to 1 kyu, then 1 dan to 9 dan. Only finished games against
Moku of at least two board-widths of moves are ranked. `settled` is `false`
while the estimate is still moving in large steps.

### `GET /api/v1/games`

Game history, newest first. Needs `games`.

| Query    | Meaning                                              |
| -------- | ---------------------------------------------------- |
| `limit`  | Games per page, 1 to 100. Default 20.                |
| `cursor` | `next_cursor` from the previous page. Omit to start. |

```json
{
  "games": [
    {
      "id": "0b6c2c0e-…",
      "opponent": "Moku",
      "board_size": 9,
      "you_played": "Black",
      "status": "finished",
      "moves_played": 54,
      "started_at": "2026-12-19T06:41:10.000Z",
      "updated_at": "2026-12-19T06:52:44.000Z",
      "result": {
        "winner": "White",
        "by": "points",
        "margin": 3.5,
        "text": "White wins by 3½",
        "you_won": false
      },
      "ranked": true,
      "rank_before": "17 kyu",
      "rank_after": "18 kyu",
      "rank_change_stones": -1.2,
      "key_moments": 4,
      "url": "https://moku.mistystep.io/api/v1/games/0b6c2c0e-…"
    }
  ],
  "total": 5,
  "next_cursor": null
}
```

- `opponent` is `Moku`, `shared board`, `friend, live` or
  `friend, correspondence`.
- `result` is `null` while a game is in progress. `by` is `points`,
  `resignation` or `time`; `margin` is in points and `null` unless `by` is
  `points`.
- `rank_change_stones` is positive when the game made the player stronger and
  `null` for unranked games. `rank_before` is `null` on their first ranked game.
- `started_at` is `null` for games begun before Moku recorded it.
- `next_cursor` is `null` on the last page.

### `GET /api/v1/games/{id}`

One game in full. Needs `games`; the `analysis` block also needs `analysis`.

Everything in the list entry above, plus:

```json
{
  "rules": "Area scoring, positional superko, no suicide, komi 6.5",
  "moves": [
    { "number": 1, "colour": "Black", "point": "E5" },
    { "number": 2, "colour": "White", "point": "C7" },
    { "number": 3, "colour": "Black", "point": "pass" }
  ],
  "sgf": "(;GM[1]FF[4]CA[UTF-8]AP[Moku]SZ[9]KM[6.5]RU[Chinese]PB[You]PW[Moku (KataGo)]DT[2026-12-19]RE[W+3.5];B[ee];W[cc];B[])",
  "analysis": {
    "engine": "KataGo",
    "about": "Moves KataGo marked as costing at least 2 points or 6% of win chance when they were played against Moku.",
    "key_moments": [
      {
        "move_number": 17,
        "colour": "Black",
        "played": "G3",
        "engine_choice": "E7",
        "points_lost": 4.6,
        "winrate_lost_percent": 21
      }
    ]
  }
}
```

Points are named as on a Go board: a column letter `A`–`T` (there is no `I`)
and a row number counted from the bottom, so `A1` is the lower-left corner.
The SGF is a complete, standard game record you can open in any Go program.
`key_moments` is empty for games that were not played against Moku.

## Errors

Errors are JSON with a sentence in `error` and a link back here in `docs`.

| Status | Meaning                                                    |
| ------ | ---------------------------------------------------------- |
| `401`  | No key, or a key that is wrong or revoked.                 |
| `403`  | The key is valid but lacks the scope this endpoint needs.  |
| `404`  | No such endpoint, or no game with that id in this account. |
| `405`  | Something other than `GET`.                                |
| `429`  | More than 120 requests in a minute on this key.            |

## For an agent reading this

Start with `GET /api/v1/me` to learn the player's rank, then page through
`GET /api/v1/games`. Fetch a game by its `url` for the move list, the SGF and
the moves KataGo marked. The marks are the engine's measurements of what a move
cost; what they mean for the player is yours to work out.
