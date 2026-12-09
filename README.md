# klencr — The smart feed which can interact with AI and people around the world.

A React Native (Expo) mobile app: a smart feed where you interact with AI and people around the world. Ask questions and receive answers from **Claude**, **ChatGPT**, **Gemini**, and **Grok**. Publish to the feed with reactions, advices, and hooking.

## Tech Stack

- **Frontend:** React Native + Expo (TypeScript)
- **Backend:** Supabase (Auth, Database, Realtime, Edge Functions)
- **AI:** Claude (Anthropic), ChatGPT (OpenAI), Gemini (Google), Grok (xAI)
- **Payments:** Stripe (subscription billing)
- **Navigation:** React Navigation (Stack + Bottom Tabs)

## Getting Started

### Prerequisites

- Node.js 18+
- Expo CLI (`npm install -g expo-cli`)
- Supabase account and project
- Stripe account
- API keys for OpenAI, Anthropic, Google AI, and xAI

### Installation

```bash
npm install
```

### Environment Setup

1. Copy `.env.example` to `.env`:
```bash
cp .env.example .env
```

2. Fill in your Supabase URL and anon key (these are safe for the client):
```
EXPO_PUBLIC_SUPABASE_URL=https://your-project.supabase.co
EXPO_PUBLIC_SUPABASE_ANON_KEY=your-anon-key
EXPO_PUBLIC_STRIPE_PUBLISHABLE_KEY=pk_test_...
```

3. Set Edge Function secrets (these are NEVER exposed to the client):
```bash
supabase secrets set OPENROUTER_API_KEY=sk-or-v1-...
supabase secrets set STRIPE_SECRET_KEY=sk_test_...
supabase secrets set STRIPE_WEBHOOK_SECRET=whsec_...
supabase secrets set STRIPE_PRICE_ID=price_...
```

### Database Setup

Run the migration in your Supabase SQL editor:

```bash
# Or use Supabase CLI:
supabase db push
```

The migration file is at `supabase/migrations/001_initial_schema.sql`.

### Deploy Edge Functions

```bash
supabase functions deploy ask-ai
supabase functions deploy stripe-webhook
```

### Run the App

```bash
npx expo start
```

**Native dev build required for video compression.** The app uses `react-native-compressor` to shrink video clips before upload. This module is not available in Expo Go — use a development build after installing dependencies:

```bash
npx expo run:ios
# or
npx expo run:android
```

Image compression uses `expo-image-manipulator` and works in Expo Go.

### Google Sign In (Android / Expo Go)

If Google login opens the browser then shows **“Failed to download remote update”**, Expo Go lost contact with the dev server when returning from Chrome. Try:

1. **Same Wi‑Fi** — phone and PC on the same network, or run `npx expo start --tunnel`
2. **Supabase redirect URLs** — in **Authentication → URL Configuration → Redirect URLs**, add the OAuth callback (shown in Metro when you tap Google sign-in in dev, typically `exp://…/--/auth/callback`). For dev/production builds also add `flip://auth/callback`
3. **Google Cloud Console** — OAuth client authorized redirect URI must include `https://<YOUR-PROJECT-REF>.supabase.co/auth/v1/callback`

The app uses `createTask: false` on Android so the browser returns to the same Expo Go instance instead of cold-restarting.

### Sign in with Apple (Supabase)

The app uses native Apple Sign In on **iOS** (`signInWithIdToken`) and Apple OAuth in the browser on **Android**.

1. **Apple Developer**
   - Enable **Sign in with Apple** for App ID `com.flip.questionnaire`
   - Create a **Services ID** (for web/Android OAuth) with return URL:
     `https://<YOUR-PROJECT-REF>.supabase.co/auth/v1/callback`
   - Create a **Sign in with Apple key** (.p8), note Key ID and Team ID

2. **Supabase Dashboard → Authentication → Providers → Apple**
   - Enable Apple
   - **Client IDs:** `com.flip.questionnaire` and your Services ID (comma-separated)
   - **Secret Key:** paste the `.p8` key contents
   - **Key ID** and **Team ID** from Apple Developer

3. **Rebuild the iOS app** after changing `usesAppleSignIn` in `app.json` (Expo dev client or EAS build required for native Apple Sign In; Expo Go may not support it).

## Project Structure

```
/app
  /screens        — Auth, HomeFeed, CreateQuestion, PostDetail, Profile, Settings, Notifications
  /components     — PostCard, AnswerCard, ReactionBar, CommentList, ModelBadge, SkeletonLoader
  /hooks          — useAuth, useFeed, useQuestion, useSubscription, useFollow, useNotifications
  /lib            — supabase.ts, stripe.ts, api.ts
  /navigation     — AppNavigator (Stack + Bottom Tabs)
  /types          — database.ts, models.ts
  /constants      — theme.ts
/supabase
  /functions
    /ask-ai       — Fans out question to 4 AI APIs in parallel
    /stripe-webhook — Handles Stripe checkout and webhook events
  /migrations     — SQL schema with RLS policies
```

## Features

- **Auth:** Google, Apple, and email/password via Supabase Auth
- **AI Answers:** Ask a question, get 4 AI responses in parallel
- **Social Feed:** Publish questions, react (Funny/Smart/God), comment in real-time
- **Follow System:** Follow users, see a "Following" feed
- **Notifications:** Real-time notifications for comments, reactions, and new followers
- **Premium:** Stripe subscription ($10/mo) for 5 questions/day vs 1 for free tier
- **Security:** All AI API keys server-side only, RLS on all tables, input sanitization

## Security

- All AI API keys stored exclusively in Supabase Edge Function secrets
- Row Level Security (RLS) enabled on every table
- Users can only read/write their own data (except published posts)
- Daily question limits enforced server-side in the Edge Function
- All user inputs sanitized before storage
