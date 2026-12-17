# Real-Time Chat App

Chat App is a full-stack application for one-to-one messaging. Sign in with Google, find someone by their display name, and start a conversation. Both participants can exchange text and images, see when the other person is typing, and check when a message has been read.

## Features

- Google sign-in through Firebase, with server-side ID token verification and application JWT sessions.
- People search that matches display names as you type.
- One-to-one text messaging with live delivery, typing indicators, online presence, and read receipts.
- PNG, JPEG, GIF, and WebP image attachments up to 5 MiB.
- Paginated message history and automatic history refresh after reconnecting.
- Duplicate protection when a message send is retried with the same client-generated ID.
- Local demo mode with two sample accounts and in-memory data.

## Application flow

```mermaid
flowchart TD
    A[Sign in with Google] --> B[Express verifies the Firebase ID token]
    B --> C[Create or load the MongoDB profile]
    C --> D[Issue a chat JWT and connect Socket.IO]
    D --> E[Search for a person and open a conversation]
    E --> F[Send text or an image through the HTTP API]
    F --> G[Check membership and save the message in MongoDB]
    G --> H[Deliver the saved message through Socket.IO]
    H --> I[Update the read receipt when the recipient opens the conversation]
```

On first sign-in, the backend saves the display name from the verified Google profile. People search waits 150 ms after the last keystroke, then requests up to 30 case-insensitive partial name matches, sorted alphabetically. The signed-in user is excluded.

The backend is a modular monolith. One Express process serves both the HTTP API and Socket.IO. Feature services handle authorization and business rules, repositories handle storage, and the Socket.IO gateway publishes events to the participants. Authentication is Google-only via Firebase (with an in-memory local demo mode for development).

## Tech stack

| Layer | Technologies |
| --- | --- |
| Frontend | React 19, Vite 7, JavaScript, CSS, Lucide React |
| Backend | Node.js, Express 5, JavaScript ES modules |
| Authentication | Firebase Authentication, Firebase Admin SDK, application JWTs |
| Real-time communication | Socket.IO 4 |
| Storage | MongoDB, Mongoose 8 |
| Rate limiting | Redis, ioredis |
| File uploads | Multer |
| CI and deployment | GitHub Actions, Render |

## Run locally

### Prerequisites

- Node.js 22.13 or newer and npm.
- For persistent mode, a MongoDB instance or Atlas connection, a Redis instance, and a Firebase project with Google sign-in enabled.

### 1. Install dependencies

From the repository root, run:

```bash
npm --prefix backend ci
npm --prefix frontend ci
```

### 2. Configure the backend

Copy [backend/.env.example](backend/.env.example) to `backend/.env` and replace the placeholders. The following values assume MongoDB and Redis are running locally.

```dotenv
PORT=4000
HOST=127.0.0.1
APP_ORIGIN=http://localhost:5173
JWT_SECRET=replace-with-a-random-secret-of-at-least-32-bytes
MONGO_URL=mongodb://127.0.0.1:27017/chat_app
REDIS_URL=redis://127.0.0.1:6379
FIREBASE_PROJECT_ID=your-firebase-project-id
```

For MongoDB Atlas, use its connection string and configure network access for the machine running the backend.

### 3. Configure the frontend

Enable **Google** under **Authentication → Sign-in method** in Firebase. Add `localhost` under **Authentication → Settings → Authorized domains**. Copy [frontend/.env.example](frontend/.env.example) to `frontend/.env.local` and fill in the values from your Firebase Web app registration.

```dotenv
VITE_API_URL=
VITE_FIREBASE_API_KEY=your-firebase-web-api-key
VITE_FIREBASE_AUTH_DOMAIN=your-project.firebaseapp.com
VITE_FIREBASE_PROJECT_ID=your-firebase-project-id
VITE_FIREBASE_APP_ID=your-firebase-web-app-id
```

Use the same Firebase project on both sides. With `VITE_API_URL` empty, Vite forwards API and Socket.IO traffic to port `4000`. If you use a different backend port, set `VITE_API_URL` to that backend's full origin.

### 4. Start the application

From the repository root, run the backend and frontend in separate terminals.

```bash
npm --prefix backend run dev
```

```bash
npm --prefix frontend run dev -- --strictPort
```

Open [http://localhost:5173](http://localhost:5173) and choose **Continue with Google**. Use a second browser profile and Google account to test both sides of a conversation. After both accounts sign in, click **+** next to **Messages** to find the other profile.

### Try the demo

For a demo without external services, start the backend with `npm --prefix backend run demo` instead. Open the frontend in two tabs, then select **Continue as Alex** in one and **Continue as Maya** in the other. Demo messages reset when the backend stops.

## Project structure

```text
frontend/
  src/
    main.jsx                Sign-in and session state
    workspace.jsx           Conversations, search, history, and message UI
    firebase-auth.js        Google sign-in through Firebase
    api.js                  HTTP client
backend/
  src/
    index.js                Process startup and shutdown
    app.js                  Express setup and route registration
    runtime.js              Dependency wiring and readiness
    modules/
      identity/             Sign-in and people controllers, HTTP auth middleware, sessions
      messaging/            Conversation and message controllers, upload middleware, services
      realtime/             Socket.IO gateway and presence service
    infrastructure/         MongoDB and Redis connections
    demo/                   In-memory demo adapters and fixtures
    shared/                 JSON responses, error middleware, input, and rate limiting
  test/                     HTTP, Socket.IO, MongoDB, and Redis tests
.github/workflows/ci.yml    Backend tests and frontend build
render.yaml                 Render service definitions
```

## Data model

- **User** stores a display name, avatar color, unique email, and unique Firebase UID for linked profiles.
- **Conversation** stores two participant IDs, a last-update timestamp, and each participant's last-read timestamp. An index on member and update time supports the conversation list.
- **Message** stores the conversation ID, sender ID, client-generated message ID, text, optional image, and creation time. A unique compound index on conversation, sender, and client ID prevents duplicate sends.

Image bytes are saved in the message document. History responses include image metadata, and the image endpoint checks conversation membership before returning bytes. Redis stores rate-limit counters. Online presence is tracked within a single backend instance.

## API reference

Protected HTTP endpoints use `Authorization: Bearer <chat-jwt>`. The Socket.IO client sends the same JWT in `auth.token` when connecting.

JSON API responses use `statusCode`, `success`, `message`, and `data`. Errors set `success` to `false` and `data` to `null`. The frontend unwraps successful responses in `api.js`. Successful image downloads return image bytes, and `/health` returns its readiness status.

| Method | Endpoint | Purpose |
| --- | --- | --- |
| GET | `/health` | Check backend readiness |
| GET | `/api/info` | Identify whether the backend is running in demo mode |
| POST | `/api/auth/firebase` | Verify the Google sign-in token and issue a chat session |
| POST | `/api/auth/demo` | Start a sample account session in demo mode |
| GET | `/api/people?q=...` | Find people by display name |
| GET | `/api/conversations` | List the user's conversations |
| POST | `/api/conversations` | Open or create a conversation using the other user's `peer` ID |
| GET | `/api/conversations/:id/messages?before=...` | Load recent or older messages |
| POST | `/api/conversations/:id/messages` | Send text or upload an image using multipart field `image` |
| POST | `/api/conversations/:id/read` | Mark the latest message as read using its `messageId` |
| GET | `/api/images/:id` | Retrieve an image as a conversation participant |

The server emits `message`, `read`, `typing`, and `presence` events. Clients report typing over Socket.IO and send messages over HTTP so the API can confirm each save.

## Build and checks

Run these commands from the repository root.

```bash
npm --prefix backend test
npm --prefix frontend run build
```

The frontend build writes to `frontend/dist/`. The demo integration test exercises HTTP and Socket.IO locally. GitHub Actions also starts disposable MongoDB and Redis services for infrastructure tests. To run those tests locally, set `RELAY_TEST_MONGO_URL` and `RELAY_TEST_REDIS_URL` to dedicated test instances.

## Troubleshooting and configuration

- **Google sign-in fails.** Check that both apps use the same Firebase project, Google is enabled, the frontend hostname is authorized, and the browser allows the popup. Use `localhost` for local Google sign-in.
- **The API or Socket.IO fails to connect.** Confirm that `/health` returns ready, the frontend's exact origin is in `APP_ORIGIN`, and the proxy or `VITE_API_URL` points to the running backend.
- **A name is missing from search.** Ask the other person to sign in once so their chat profile exists, then search by display name.
- **An image upload is rejected.** Use PNG, JPEG, GIF, or WebP within the 5 MiB limit.

For deployment, [render.yaml](render.yaml) defines a static frontend and an Express web service. Set `APP_ORIGIN` to the frontend's HTTPS origin, set `VITE_API_URL` to the backend's HTTPS origin, and authorize the deployed frontend hostname in Firebase. Supply the database, Redis, and Firebase settings through Render. The blueprint runs deployments after GitHub checks pass on `main`.
