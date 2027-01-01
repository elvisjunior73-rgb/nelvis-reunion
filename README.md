# NELVIS RÉUNION

A participant for Google Meet that you run yourself. It asks to join like any guest, announces itself, listens, speaks, and leaves. You drive it with a small API.

[Version française](README.fr.md)

What it does in the call is up to a **web page** you write. For that page, the microphone is the sound of the meeting, and the speakers are heard by everyone in the meeting. A recorder is included as an example. An assistant, an interpreter or a jingle player is just another page.

## Never hidden

That is the rule of the project:

- it joins under a visible name, and the host decides;
- it writes an announcement in the chat **before** it can hear anything. If the chat is closed, it leaves;
- if the host or Google refuses, it stops and says so. It does not try another way in.

Recording or transcribing people needs their agreement in many countries. The announcement helps, but asking remains your job.

## Install

You need Docker and 2 GB of memory per meeting.

```sh
git clone https://github.com/elvisjunior73-rgb/nelvis-reunion && cd nelvis-reunion && ./install.sh
```

## Use

Send the recorder to a meeting, then let it in:

```sh
. ./.env
curl http://127.0.0.1:8271/api/v1/bot -H "Authorization: Token $API_KEY" -d '{
  "meeting_url": "https://meet.google.com/abc-defg-hij",
  "bot_name": "Note taker (AI)",
  "announcement": "Hello, I record this call for Ana. Ask her to remove me if you do not agree.",
  "page": "'"$PAGES"'monday-meeting"
}'
```

The recording is `recordings/monday-meeting.webm` in the data volume.

| Route | |
| --- | --- |
| `POST /api/v1/bot` | Send a participant, now or at `join_at` |
| `GET /api/v1/bot`, `GET /api/v1/bot/:id` | State: `scheduled`, `joining`, `waiting`, `in_call`, `done`, `denied`, `blocked`, `cancelled`, `error`, with the reason in `detail` |
| `POST /api/v1/bot/:id/leave_call`, `DELETE /api/v1/bot/:id` | Leave, or cancel |
| `GET /api/v1/bot/:id/screenshot` | What the page showed when it failed |

The shape of the requests follows the Recall.ai API (`output_media.camera.config.url`, `chat.on_bot_join.message` and `automatic_leave` are understood). This project is not affiliated with Recall.ai or Google and contains none of their code.

Your own page: add the start of its address to `PAGES`. If it defines `globalThis.onMeetingEnd`, that function runs before the browser closes.

## Limits

- Google Meet only. No Zoom, no Teams.
- Google changes its pages and can refuse an automated guest. When that happens, the participant reports `blocked` or `error`. The texts it looks for are at the top of `meet.js`.
- The tests use a fake meeting, with real browsers and real sound. They cannot prove that today's Google Meet page still matches.
- Sound only: the page is not shown as a camera. No transcription included.

Vexa and Attendee are larger projects with more platforms and transcription. Look at them too.

Licence: [AGPL-3.0](LICENSE). [Free and paid](COMMERCIAL.md) · [Contributing](CONTRIBUTING.md) · [Security](SECURITY.md)
