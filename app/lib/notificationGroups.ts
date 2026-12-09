import type { Notification, User } from '../types/database';
import type { ReactionType } from '../types/models';
import { reactionEmoji } from '../types/models';

export type NotificationActor = Pick<User, 'id' | 'display_name' | 'avatar_url'> & {
  reaction_type?: ReactionType | null;
};

export type NotificationGroup = {
  key: string;
  type: string;
  items: Notification[];
  latest: Notification;
  post_id?: string | null;
  post?: Notification['post'];
  actors: NotificationActor[];
  actorCount: number;
  unread: boolean;
  count: number;
};

function getGroupKey(notification: Notification): string {
  if (notification.type === 'message' && notification.conversation_id) {
    return `message:${notification.conversation_id}`;
  }
  if ((notification.type === 'comment' || notification.type === 'reaction') && notification.post_id) {
    return `${notification.type}:${notification.post_id}`;
  }
  if (notification.type === 'follow') {
    return 'follow';
  }
  return `single:${notification.id}`;
}

const MESSAGE_REACTION_INFER: { type: ReactionType; token: string }[] = [
  { type: 'funny', token: '😄' },
  { type: 'smart', token: '🧠' },
  { type: 'god', token: '🔥' },
];

export function inferNotificationReactionType(notification: Notification): ReactionType | null {
  if (notification.reaction_type) return notification.reaction_type;
  if (notification.type !== 'reaction') return null;
  for (const { type, token } of MESSAGE_REACTION_INFER) {
    if (notification.message.includes(token)) return type;
  }
  return null;
}

function extractActors(items: Notification[]): NotificationActor[] {
  const seen = new Set<string>();
  const actors: NotificationActor[] = [];

  for (const item of items) {
    const id = item.actor_id ?? item.actor?.id;
    if (!id || seen.has(id)) continue;
    seen.add(id);
    actors.push({
      id,
      display_name: item.actor?.display_name?.trim() || 'Someone',
      avatar_url: item.actor?.avatar_url ?? null,
      reaction_type: inferNotificationReactionType(item),
    });
    if (actors.length >= 3) break;
  }

  return actors;
}

function countUniqueActors(items: Notification[]): number {
  const ids = new Set<string>();
  for (const item of items) {
    const id = item.actor_id ?? item.actor?.id;
    if (id) ids.add(id);
  }
  return ids.size || items.length;
}

function formatGroupedActorNames(actors: NotificationActor[], totalActors: number): string {
  const names = actors.map((a) => a.display_name).filter(Boolean);

  if (totalActors <= 1) {
    return names[0] ?? 'Someone';
  }
  if (totalActors === 2) {
    const first = names[0] ?? 'Someone';
    const second = names[1] ?? 'someone else';
    return `${first} and ${second}`;
  }
  if (names.length >= 2) {
    const others = totalActors - 2;
    return `${names[0]}, ${names[1]} and ${others} other${others === 1 ? '' : 's'}`;
  }
  return `${names[0] ?? 'Someone'} and ${totalActors - 1} others`;
}

export function buildGroupMessage(group: NotificationGroup): string {
  if (group.count === 1) {
    return group.latest.message;
  }

  const names = formatGroupedActorNames(group.actors, group.actorCount);

  switch (group.type) {
    case 'reaction': {
      const emoji = reactionEmoji(inferNotificationReactionType(group.latest));
      return emoji
        ? `${names} reacted ${emoji} to your post`
        : `${names} reacted to your post`;
    }
    case 'comment':
      return `${names} left advice on your post`;
    case 'follow':
      return `${names} hooked you`;
    case 'message':
      return group.count === 1 ? group.latest.message : `${names} sent you messages`;
    default:
      return group.latest.message;
  }
}

/** Group notifications that refer to the same post / activity type. Preserves newest-first order. */
export function groupNotifications(notifications: Notification[]): NotificationGroup[] {
  const map = new Map<string, Notification[]>();
  const order: string[] = [];

  for (const notification of notifications) {
    const key = getGroupKey(notification);
    if (!map.has(key)) {
      map.set(key, []);
      order.push(key);
    }
    map.get(key)!.push(notification);
  }

  return order.map((key) => {
    const items = map.get(key)!;
    const latest = items[0];
    const actors = extractActors(items);
    const actorCount = countUniqueActors(items);
    const post = latest.post ?? items.find((item) => item.post)?.post ?? null;

    return {
      key,
      type: latest.type,
      items,
      latest,
      post_id: latest.post_id,
      post,
      actors,
      actorCount,
      unread: items.some((item) => !item.is_read),
      count: items.length,
    };
  });
}

export function getNotificationPostPreviewUrl(group: NotificationGroup): string | null {
  return group.post?.video_thumbnail_url ?? group.post?.image_url ?? null;
}
