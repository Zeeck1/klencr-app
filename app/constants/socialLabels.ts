/** User-facing copy for Hook / Collect features (APIs and DB keep follow/saved names). */
export const SocialLabels = {
  hook: 'Hook',
  hooked: 'Hooked',
  hooking: 'Hooking',

  hookUser: 'Hook this user',
  hookUserShort: 'Hook user',
  hookedTapToUnhook: 'Hooked, tap to unhook',

  collectionsTab: 'Collections',
  collectPost: 'Collect post',
  removeFromCollection: 'Remove from collection',
  addedToCollections: 'Added to collections',

  hookedOnly: 'Hooked only',

  noCollectionsYet: 'Nothing in your collections yet',
  noPublicCollections: 'No public collections',
  noHookedYet: 'No one hooked yet',
  notHookingAnyone: 'Not hooking anyone yet',

  privateHookLists: 'Private Hooked and Hooking',
  privateHookListsDesc:
    'When on, only you can open Hooked and Hooking to see who those people are. Others still see the totals, not the lists.',

  privateCollectedPosts: 'Private collections',
  privateCollectedPostsDesc:
    'When on, only you can see your Collections tab and collected posts on your profile. Others will not see the Collections tab at all.',

  hookSomeUsers: 'Hook some users to start a conversation',
  hookedYouNotification: (name: string) => `${name} hooked you`,
} as const;
