export interface User {
  id: string;
  email: string;
  display_name: string;
  avatar_url: string | null;
  /** Cover image behind profile header; public Storage URL. */
  background_avatar_url: string | null;
  is_premium: boolean;
  /**
   * When set (0–999), caps AI asks per day for this user; overrides tier defaults.
   * When null, server uses 1/day (free) or 5/day (Pro). Editable only in Supabase / service role.
   */
  daily_ai_question_limit: number | null;
  /**
   * When set (0–999), caps video posts per UTC day for this user; overrides tier defaults.
   * When null, server uses 0/day (free) or 3/day (Pro). Editable only in Supabase / service role.
   */
  daily_video_post_limit: number | null;
  /** When true, others cannot start or continue sending DMs to this user. */
  incoming_messages_disabled?: boolean;
  /** When true, others see follower/following counts but not the member lists (names/avatars). */
  follow_lists_hidden?: boolean;
  /** When true, others cannot see the Saved tab or saved posts on this profile. */
  saved_posts_hidden?: boolean;
  /** Base64-encoded X25519 public key (legacy, unused). */
  public_key?: string | null;
  /** Short profile bio (max ~300 chars in DB). */
  bio?: string | null;
  /** Up to 3 short profile tags, e.g. 'Singer', 'IT Technician'. */
  tags?: string[] | null;
  created_at: string;
}

/** Who can see a published post (drafts are always only visible to the author). */
export type PostVisibility = 'public' | 'followers' | 'private';

export interface Question {
  id: string;
  user_id: string;
  question_text: string;
  /** Lowercase #hashtag tokens from question_text (server-maintained; see migration `026_post_hashtags_search.sql`). */
  hashtags?: string[] | null;
  image_url: string | null;
  /** Video attachment (public Storage URL). Smart Feed Normal AI: free users allowed within daily quota. */
  video_url?: string | null;
  video_thumbnail_url?: string | null;
  video_duration_sec?: number | null;
  is_published: boolean;
  /** public = explore + profile; followers = following feed + followers on profile; private = only author. */
  visibility?: PostVisibility;
  /** True when author used Surprised! — show S badge in feed */
  is_surprised: boolean;
  /** When true, reactor avatars/list are hidden from non-owners (counts stay visible). */
  reactions_hidden?: boolean;
  /** smartfeed = feed post; chat = AI Studio. Set by ask-ai when the question is created. */
  ask_source?: 'smartfeed' | 'chat' | null;
  /** normal | latest — used for Smart Feed Normal AI daily quota. */
  ai_model_tier?: 'normal' | 'latest' | null;
  created_at: string;
}

export interface AiAnswer {
  id: string;
  question_id: string;
  model_name: 'claude' | 'chatgpt' | 'gemini' | 'grok' | 'klencr';
  answer_text: string;
  created_at: string;
}

export interface Reaction {
  id: string;
  post_id: string;
  user_id: string;
  reaction_type: 'funny' | 'smart' | 'god';
  created_at: string;
}

export interface Comment {
  id: string;
  post_id: string;
  user_id: string;
  comment_text: string;
  created_at: string;
  /** Set when this advice is a reply; must reference another row on the same post. */
  parent_id?: string | null;
  /** `is_premium` included when loaded from API or realtime with profile join. */
  user?: Pick<User, 'display_name' | 'avatar_url'> & { id?: string; is_premium?: boolean };
  likes_count?: number;
  liked_by_me?: boolean;
  ai_mention?: {
    model_name: 'claude' | 'chatgpt' | 'gemini' | 'grok';
    prompt_text: string;
  } | null;
}

export interface UserPushToken {
  id: string;
  user_id: string;
  expo_push_token: string;
  platform: string;
  created_at: string;
  updated_at: string;
}

export interface Notification {
  id: string;
  user_id: string;
  type: string;
  message: string;
  is_read: boolean;
  created_at: string;
  /** Post this notification refers to (comment/reaction). */
  post_id?: string | null;
  /** User that caused the notification (commenter / reactor / follower). */
  actor_id?: string | null;
  /** Reaction kind when type = reaction. */
  reaction_type?: Reaction['reaction_type'] | null;
  /** DM thread when type = message. */
  conversation_id?: string | null;
  /** Joined actor profile when loaded from API. */
  actor?: Pick<User, 'id' | 'display_name' | 'avatar_url'> | null;
  /** Joined post preview when loaded from API. */
  post?: Pick<Question, 'id' | 'image_url' | 'video_thumbnail_url'> | null;
}

export interface Follow {
  id: string;
  follower_id: string;
  following_id: string;
  created_at: string;
}

export type OpenRouterUsageSource = 'chat' | 'smartfeed' | 'moderation';
export type OpenRouterUsageStatus = 'success' | 'error';

export interface OpenRouterUsageLog {
  id: string;
  user_id: string;
  question_id: string | null;
  source: OpenRouterUsageSource;
  status: OpenRouterUsageStatus;
  app_model: AiAnswer['model_name'] | 'unknown';
  openrouter_model: string | null;
  provider: string | null;
  generation_id: string | null;
  prompt_tokens: number | null;
  completion_tokens: number | null;
  total_tokens: number | null;
  cost_usd: number | null;
  /** Stored as cost_usd × 2; counts toward Premium monthly AI cap. */
  billable_cost_usd: number | null;
  generation_speed_tps: number | null;
  finish_reason: string | null;
  api_key_label: string | null;
  has_vision: boolean;
  latency_ms: number | null;
  error_message: string | null;
  created_at: string;
}

export interface OpenRouterUsageSummary {
  total_requests: number;
  successful_requests: number;
  failed_requests: number;
  total_prompt_tokens: number;
  total_completion_tokens: number;
  total_tokens: number;
  total_cost_usd: number;
  total_billable_cost_usd: number;
  avg_speed_tps: number | null;
}

export interface PremiumAiModelBillableRow {
  source: 'chat' | 'smartfeed';
  app_model: AiAnswer['model_name'] | 'unknown';
  billable_usd: number;
  requests: number;
}

export interface PremiumAiBillableUsage {
  billable_used_usd: number;
  billable_limit_usd: number;
  percent_used: number;
  is_exhausted: boolean;
  period_start: string;
  period_end: string;
  ai_studio_billable_usd: number;
  smartfeed_billable_usd: number;
  model_breakdown: PremiumAiModelBillableRow[];
}

export interface QuestionWithAnswers extends Question {
  /** Present when viewer is logged in and author is not the viewer; whether viewer follows the author. */
  user?: Pick<User, 'id' | 'display_name' | 'avatar_url' | 'is_premium'> & { is_following?: boolean };
  ai_answers: AiAnswer[];
  reaction_counts: ReactionCounts;
  comment_count: number;
  user_reaction?: Reaction['reaction_type'] | null;
  /** True when the signed-in viewer has saved this post. */
  user_saved?: boolean;
}

export interface ReactionCounts {
  funny: number;
  smart: number;
  god: number;
}

export interface ProfileData {
  user: User;
  follower_count: number;
  following_count: number;
  is_following: boolean;
  posts: QuestionWithAnswers[];
}

export interface Conversation {
  id: string;
  user1_id: string;
  user2_id: string;
  last_message_text: string | null;
  last_message_at: string | null;
  created_at: string;
}

export interface Message {
  id: string;
  conversation_id: string;
  sender_id: string;
  text: string;
  created_at: string;
  read_at: string | null;
}
