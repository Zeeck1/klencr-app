import React, { useState, useCallback, useRef, useEffect, useLayoutEffect, useMemo } from 'react';
import {
  View,
  Text,
  FlatList,
  TouchableOpacity,
  StyleSheet,
  KeyboardAvoidingView,
  Keyboard,
  Platform,
  ActivityIndicator,
  Alert,
  TextInput,
  type ListRenderItemInfo,
  type NativeSyntheticEvent,
  type NativeScrollEvent,
} from 'react-native';
import Swipeable, {
  type SwipeableMethods,
} from 'react-native-gesture-handler/ReanimatedSwipeable';
import { useRoute, useNavigation, useFocusEffect, type RouteProp } from '@react-navigation/native';
import { useHeaderHeight } from '@react-navigation/elements';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import * as Clipboard from 'expo-clipboard';
import { Image } from 'expo-image';
import { useTheme } from '../contexts/ThemeContext';
import { useAuth } from '../contexts/AuthContext';
import type { ChatStackParamList } from '../navigation/types';
import { useChat } from '../hooks/useChat';
import { useChatPresence } from '../hooks/useChatPresence';
import { PremiumBlueMark } from '../components/PremiumBlueMark';
import { ChatMessageComposer } from '../components/ChatMessageComposer';
import { ChatMessageBubble, type ChatReplyTarget } from '../components/ChatMessageBubble';
import { markMessageNotificationsRead } from '../lib/api';
import { setActiveChatConversationId } from '../lib/activeChatThread';
import { refreshChatPresenceState } from '../lib/chatPresence';
import {
  getOrCreateConversation,
  getUserIncomingMessagesDisabled,
  getChatRelationshipState,
  blockUser,
  unblockUser,
  muteChatPeer,
  unmuteChatPeer,
  clearConversationHistoryForMe,
  type ChatRelationshipState,
} from '../lib/chatService';
import type { MessageRow } from '../lib/chatService';
import { Spacing, FontSize, tabBarOuterStyle } from '../constants/theme';

function accentFromId(id: string): string {
  const accents = ['#6C5CE7', '#00CEC9', '#F59E0B', '#EC4899', '#10B981', '#3B82F6', '#EF4444', '#8B5CF6'];
  let hash = 0;
  for (let i = 0; i < id.length; i++) hash = (hash * 31 + id.charCodeAt(i)) | 0;
  return accents[Math.abs(hash) % accents.length];
}

/** Pixels from the latest message before we treat the user as "at bottom". */
const SCROLL_BOTTOM_THRESHOLD = 96;

export function ChatThreadScreen() {
  const route = useRoute<RouteProp<ChatStackParamList, 'ChatThread'>>();
  const navigation = useNavigation();
  const { peerId, conversationId: routeConvoId, peerName, accentColor, peerAvatarUrl, peerIsPremium } = route.params;
  const { colors } = useTheme();
  const { user } = useAuth();
  const { isPeerOnline } = useChatPresence();
  const peerOnline = isPeerOnline(peerId);
  const insets = useSafeAreaInsets();
  const headerHeight = useHeaderHeight();
  const listRef = useRef<FlatList<MessageRow>>(null);
  const composerInputRef = useRef<TextInput>(null);
  const openSwipeRef = useRef<SwipeableMethods | null>(null);
  const isNearBottomRef = useRef(true);
  const pendingInitialScrollRef = useRef(true);
  const [showScrollToBottom, setShowScrollToBottom] = useState(false);

  const [conversationId, setConversationId] = useState<string | null>(routeConvoId ?? null);
  const [resolving, setResolving] = useState(!routeConvoId);
  const [peerBlocksIncoming, setPeerBlocksIncoming] = useState(false);
  const [rel, setRel] = useState<ChatRelationshipState | null>(null);
  /** Safe-area bottom under the composer is wrong while the keyboard is up — it duplicates space above the keyboard. */
  const [keyboardVisible, setKeyboardVisible] = useState(false);

  useEffect(() => {
    const showEvt = Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow';
    const hideEvt = Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide';
    const subShow = Keyboard.addListener(showEvt, () => setKeyboardVisible(true));
    const subHide = Keyboard.addListener(hideEvt, () => setKeyboardVisible(false));
    return () => {
      subShow.remove();
      subHide.remove();
    };
  }, []);

  const refreshRel = useCallback(async () => {
    if (!user?.id) return;
    try {
      setRel(await getChatRelationshipState(user.id, peerId));
    } catch {
      setRel({ iBlockedThem: false, theyBlockedMe: false, iMutedThem: false });
    }
  }, [user?.id, peerId]);

  const refreshPeerDmPref = useCallback(() => {
    getUserIncomingMessagesDisabled(peerId).then(setPeerBlocksIncoming).catch(() => setPeerBlocksIncoming(false));
  }, [peerId]);

  useEffect(() => {
    refreshRel();
  }, [refreshRel]);

  const peerDisplayName = peerName || 'User';
  const peerAccent = accentColor || accentFromId(peerId);

  const goToPeerProfile = useCallback(() => {
    // Walk to root stack — UserProfile lives on Root, not the Chat tab stack
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    let nav: any = navigation;
    while (nav.getParent?.()) {
      nav = nav.getParent();
    }
    nav.navigate('UserProfile', { userId: peerId });
  }, [navigation, peerId]);

  const openPrivacyMenu = useCallback(() => {
    if (!user?.id) return;
    const r = rel ?? { iBlockedThem: false, theyBlockedMe: false, iMutedThem: false };

    const actions: {
      text: string;
      onPress?: () => void;
      style?: 'default' | 'cancel' | 'destructive';
    }[] = [];

    if (r.iBlockedThem) {
      actions.push({
        text: 'Unblock',
        onPress: () => {
          unblockUser(peerId)
            .then(() => refreshRel())
            .catch((e) => Alert.alert('Error', e instanceof Error ? e.message : 'Failed'));
        },
      });
    } else if (!r.theyBlockedMe) {
      actions.push({
        text: 'Block',
        style: 'destructive',
        onPress: () => {
          Alert.alert(
            'Block this person?',
            'You won’t be able to send each other messages. You can unblock them later from this menu.',
            [
              { text: 'Cancel', style: 'cancel' },
              {
                text: 'Block',
                style: 'destructive',
                onPress: async () => {
                  try {
                    await blockUser(peerId);
                    await refreshRel();
                    navigation.goBack();
                  } catch (e: unknown) {
                    Alert.alert('Error', e instanceof Error ? e.message : 'Could not block');
                  }
                },
              },
            ],
          );
        },
      });
    }

    if (r.iMutedThem) {
      actions.push({
        text: 'Unmute notifications',
        onPress: () => {
          unmuteChatPeer(peerId)
            .then(() => refreshRel())
            .catch((e) => Alert.alert('Error', e instanceof Error ? e.message : 'Failed'));
        },
      });
    } else {
      actions.push({
        text: 'Mute notifications',
        onPress: () => {
          Alert.alert(
            'Mute this chat?',
            'You won’t see their new messages here and they won’t add to your unread count until you unmute.',
            [
              { text: 'Cancel', style: 'cancel' },
              {
                text: 'Mute',
                onPress: () => {
                  muteChatPeer(peerId)
                    .then(() => refreshRel())
                    .catch((e) => Alert.alert('Error', e instanceof Error ? e.message : 'Failed'));
                },
              },
            ],
          );
        },
      });
    }

    actions.push({ text: 'Cancel', style: 'cancel' });

    Alert.alert('Block & mute', undefined, actions);
  }, [rel, user?.id, peerId, refreshRel, navigation]);

  const confirmDeleteChat = useCallback(() => {
    if (!conversationId) {
      Alert.alert('Messages', 'Chat is still loading. Try again in a moment.');
      return;
    }
    Alert.alert(
      'Delete this chat?',
      'This clears the history on your side only. The other person still has their messages unless they delete too. If they message you again, the chat can reappear in your list.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete for me',
          style: 'destructive',
          onPress: async () => {
            try {
              await clearConversationHistoryForMe(conversationId);
              navigation.goBack();
            } catch (e: unknown) {
              Alert.alert('Error', e instanceof Error ? e.message : 'Could not delete chat');
            }
          },
        },
      ],
    );
  }, [conversationId, navigation]);

  const openChatMenu = useCallback(() => {
    if (!user?.id) return;
    Alert.alert('Chat', undefined, [
      {
        text: 'View profile',
        onPress: goToPeerProfile,
      },
      {
        text: 'Block / mute…',
        onPress: () => openPrivacyMenu(),
      },
      {
        text: 'Delete chat…',
        style: 'destructive',
        onPress: () => confirmDeleteChat(),
      },
      { text: 'Cancel', style: 'cancel' },
    ]);
  }, [user?.id, openPrivacyMenu, confirmDeleteChat, goToPeerProfile]);

  useLayoutEffect(() => {
    navigation.setOptions({
      headerTitle: () => (
        <TouchableOpacity
          onPress={goToPeerProfile}
          style={styles.headerTitleRow}
          activeOpacity={0.75}
          accessibilityRole="button"
          accessibilityLabel={`View ${peerDisplayName} profile`}
        >
          <View style={styles.headerAvatarWrap}>
            <View
              style={[
                styles.headerAvatarRing,
                { backgroundColor: peerAvatarUrl ? 'transparent' : peerAccent + '22', borderColor: peerAccent + '55' },
              ]}
            >
              {peerAvatarUrl ? (
                <Image source={{ uri: peerAvatarUrl }} style={styles.headerAvatarImage} contentFit="cover" cachePolicy="memory-disk" />
              ) : (
                <View style={[styles.headerAvatarPlaceholder, { backgroundColor: peerAccent + '18' }]}>
                  <Text style={[styles.headerAvatarLetter, { color: peerAccent }]}>
                    {peerDisplayName[0]?.toUpperCase() ?? '?'}
                  </Text>
                </View>
              )}
            </View>
            {peerOnline ? (
              <View
                style={[
                  styles.headerAvatarOnlineDot,
                  { borderColor: colors.headerBackground, backgroundColor: colors.success },
                ]}
              />
            ) : null}
          </View>
          <View style={styles.headerTitleTextWrap} pointerEvents="none">
            <View style={styles.headerNameRow}>
              <Text style={[styles.headerTitleName, { color: colors.text }]} numberOfLines={1}>
                {peerDisplayName}
              </Text>
              {peerIsPremium ? <PremiumBlueMark size={16} style={{ flexShrink: 0 }} /> : null}
            </View>
          </View>
        </TouchableOpacity>
      ),
      headerRight: () => (
        <TouchableOpacity
          onPress={openChatMenu}
          style={{ paddingHorizontal: Spacing.md }}
          accessibilityRole="button"
          accessibilityLabel="Chat options"
        >
          <Ionicons name="ellipsis-horizontal" size={24} color={colors.primary} />
        </TouchableOpacity>
      ),
    });
  }, [
    navigation,
    openChatMenu,
    goToPeerProfile,
    colors.primary,
    colors.text,
    peerDisplayName,
    peerAvatarUrl,
    peerAccent,
    peerIsPremium,
    peerOnline,
    colors.headerBackground,
    colors.success,
  ]);

  // If no conversation ID was passed, resolve it
  useEffect(() => {
    if (routeConvoId || !user) return;
    let cancelled = false;

    setResolving(true);
    getOrCreateConversation(peerId)
      .then((id) => {
        if (!cancelled) setConversationId(id);
      })
      .catch((err) => {
        const msg = err instanceof Error ? err.message : 'Could not open chat';
        Alert.alert('Messages', msg, [{ text: 'OK', onPress: () => navigation.goBack() }]);
      })
      .finally(() => {
        if (!cancelled) setResolving(false);
      });

    return () => { cancelled = true; };
  }, [routeConvoId, user, peerId, navigation]);

  useFocusEffect(
    useCallback(() => {
      refreshPeerDmPref();
      refreshRel();
      setActiveChatConversationId(conversationId);
      refreshChatPresenceState();
      if (conversationId) {
        void markMessageNotificationsRead(conversationId);
      }
      const tabNav = navigation.getParent();
      const base = tabBarOuterStyle(colors);
      tabNav?.setOptions({
        tabBarStyle: { ...base, display: 'none' },
      });
      return () => {
        setActiveChatConversationId(null);
        tabNav?.setOptions({ tabBarStyle: base });
      };
    }, [navigation, colors, refreshPeerDmPref, refreshRel, conversationId]),
  );

  const conversationMessagingBlocked = !!(rel?.iBlockedThem || rel?.theyBlockedMe);

  const { messages, loading, sending, error, send, loadMore, hasMore } = useChat(
    conversationId,
    user?.id ?? '',
    { suppressIncomingFromPeer: !!rel?.iMutedThem, peerId },
  );
  const [draft, setDraft] = useState('');
  const [replyTo, setReplyTo] = useState<ChatReplyTarget | null>(null);
  const [highlightedMessageId, setHighlightedMessageId] = useState<string | null>(null);
  const highlightTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const messageById = useMemo(() => {
    const map = new Map<string, MessageRow>();
    for (const message of messages) {
      map.set(message.id, message);
    }
    return map;
  }, [messages]);

  const messageIndexById = useMemo(() => {
    const map = new Map<string, number>();
    messages.forEach((message, index) => {
      map.set(message.id, index);
    });
    return map;
  }, [messages]);

  const replySenderName = useCallback(
    (senderId: string) => (senderId === user?.id ? 'You' : peerDisplayName),
    [user?.id, peerDisplayName],
  );

  const getReplyPreviewForMessage = useCallback(
    (message: MessageRow) => {
      const replyId = message.reply_to_message_id;
      if (!replyId) return null;
      const parent = messageById.get(replyId);
      if (!parent) {
        return { text: 'Original message', senderName: 'Unknown', messageId: replyId };
      }
      return {
        text: parent.text,
        senderName: replySenderName(parent.sender_id),
        messageId: replyId,
      };
    },
    [messageById, replySenderName],
  );

  const handleReply = useCallback((target: ChatReplyTarget) => {
    setReplyTo(target);
    setTimeout(() => composerInputRef.current?.focus(), 50);
  }, []);

  const handleSwipeOpen = useCallback((ref: SwipeableMethods) => {
    if (openSwipeRef.current && openSwipeRef.current !== ref) {
      openSwipeRef.current.close();
    }
    openSwipeRef.current = ref;
  }, []);

  const flashHighlight = useCallback((messageId: string) => {
    if (highlightTimerRef.current) {
      clearTimeout(highlightTimerRef.current);
    }
    setHighlightedMessageId(messageId);
    highlightTimerRef.current = setTimeout(() => {
      setHighlightedMessageId(null);
      highlightTimerRef.current = null;
    }, 1600);
  }, []);

  useEffect(() => {
    return () => {
      if (highlightTimerRef.current) {
        clearTimeout(highlightTimerRef.current);
      }
    };
  }, []);

  const scrollToMessageId = useCallback(
    (messageId: string) => {
      const index = messageIndexById.get(messageId);
      if (index == null) return;

      pendingInitialScrollRef.current = false;
      isNearBottomRef.current = false;
      setShowScrollToBottom(true);

      listRef.current?.scrollToIndex({
        index,
        animated: true,
        viewPosition: 0.35,
      });
      flashHighlight(messageId);
    },
    [flashHighlight, messageIndexById],
  );

  const handleScrollToIndexFailed = useCallback(
    (info: { index: number; averageItemLength: number }) => {
      listRef.current?.scrollToOffset({
        offset: Math.max(0, info.averageItemLength * info.index),
        animated: true,
      });
      const message = messages[info.index];
      if (message) {
        setTimeout(() => flashHighlight(message.id), 250);
      }
    },
    [flashHighlight, messages],
  );

  const scrollToBottom = useCallback((animated = true) => {
    listRef.current?.scrollToEnd({ animated });
    isNearBottomRef.current = true;
    setShowScrollToBottom(false);
  }, []);

  useEffect(() => {
    pendingInitialScrollRef.current = true;
    isNearBottomRef.current = true;
    setShowScrollToBottom(false);
  }, [conversationId]);

  useEffect(() => {
    if (resolving || loading) return;

    pendingInitialScrollRef.current = true;
    isNearBottomRef.current = true;
    setShowScrollToBottom(false);

    const scroll = () => scrollToBottom(false);
    scroll();
    const t1 = setTimeout(scroll, 0);
    const t2 = setTimeout(scroll, 100);
    const t3 = setTimeout(() => {
      scroll();
      pendingInitialScrollRef.current = false;
    }, 300);

    return () => {
      clearTimeout(t1);
      clearTimeout(t2);
      clearTimeout(t3);
    };
  }, [resolving, loading, messages.length, conversationId, scrollToBottom]);

  useFocusEffect(
    useCallback(() => {
      pendingInitialScrollRef.current = true;
      isNearBottomRef.current = true;
      setShowScrollToBottom(false);

      if (!resolving && !loading) {
        const t1 = setTimeout(() => scrollToBottom(false), 0);
        const t2 = setTimeout(() => scrollToBottom(false), 150);
        return () => {
          clearTimeout(t1);
          clearTimeout(t2);
        };
      }

      return undefined;
    }, [resolving, loading, scrollToBottom]),
  );

  const handleListScroll = useCallback(
    (e: NativeSyntheticEvent<NativeScrollEvent>) => {
      const { contentOffset, contentSize, layoutMeasurement } = e.nativeEvent;
      if (layoutMeasurement.height <= 0) return;
      const distanceFromBottom =
        contentSize.height - layoutMeasurement.height - contentOffset.y;
      const nearBottom = distanceFromBottom <= SCROLL_BOTTOM_THRESHOLD;
      isNearBottomRef.current = nearBottom;
      setShowScrollToBottom(!nearBottom && messages.length > 0);
    },
    [messages.length],
  );

  const handleContentSizeChange = useCallback(() => {
    if (pendingInitialScrollRef.current || isNearBottomRef.current) {
      listRef.current?.scrollToEnd({ animated: false });
      if (pendingInitialScrollRef.current) {
        pendingInitialScrollRef.current = false;
      }
    }
  }, []);

  useEffect(() => {
    if (messages.length === 0) {
      isNearBottomRef.current = true;
      setShowScrollToBottom(false);
    }
  }, [messages.length]);

  const composerBlockedMessage = useMemo(() => {
    if (conversationMessagingBlocked) {
      return rel?.theyBlockedMe
        ? 'You can’t send messages — this person blocked you.'
        : 'You blocked this person. Unblock from the ··· menu to message again.';
    }
    if (peerBlocksIncoming) {
      return 'This person isn’t accepting messages. You can still read earlier messages in this chat.';
    }
    return null;
  }, [conversationMessagingBlocked, peerBlocksIncoming, rel?.theyBlockedMe]);

  const handleSend = useCallback(() => {
    if (peerBlocksIncoming || conversationMessagingBlocked) return;
    const t = draft.trim();
    if (!t) return;
    send(t, replyTo?.id ?? null);
    setDraft('');
    setReplyTo(null);
    setTimeout(() => scrollToBottom(true), 100);
  }, [draft, send, peerBlocksIncoming, conversationMessagingBlocked, scrollToBottom, replyTo]);

  const handleLongPressMessage = useCallback((message: MessageRow) => {
    if (!message.text || message.id.startsWith('optimistic-')) return;
    Alert.alert(
      'Message',
      undefined,
      [
        {
          text: 'Reply',
          onPress: () => {
            handleReply({
              id: message.id,
              text: message.text,
              senderId: message.sender_id,
              senderName: replySenderName(message.sender_id),
            });
          },
        },
        {
          text: 'Copy',
          onPress: async () => {
            try {
              await Clipboard.setStringAsync(message.text);
            } catch {
              // no-op
            }
          },
        },
        { text: 'Cancel', style: 'cancel' },
      ],
      { cancelable: true },
    );
  }, [handleReply, replySenderName]);

  const renderMessage = useCallback(
    ({ item }: ListRenderItemInfo<MessageRow>) => {
      const mine = item.sender_id === user?.id;

      return (
        <ChatMessageBubble
          message={item}
          mine={mine}
          colors={colors}
          replyPreview={getReplyPreviewForMessage(item)}
          highlighted={highlightedMessageId === item.id}
          onReply={handleReply}
          onPressReplyQuote={scrollToMessageId}
          onLongPress={handleLongPressMessage}
          onSwipeOpen={handleSwipeOpen}
          replySenderName={replySenderName}
        />
      );
    },
    [colors, user?.id, getReplyPreviewForMessage, handleReply, handleLongPressMessage, handleSwipeOpen, replySenderName, highlightedMessageId, scrollToMessageId],
  );

  if (resolving || (loading && messages.length === 0)) {
    return (
      <View style={[styles.screen, styles.centered, { backgroundColor: colors.background }]}>
        <ActivityIndicator size="large" color={colors.primary} />
      </View>
    );
  }

  return (
    <KeyboardAvoidingView
      style={[styles.screen, { backgroundColor: colors.background }]}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      keyboardVerticalOffset={Platform.OS === 'ios' ? headerHeight : 0}
    >
      {error && (
        <View style={[styles.errorBanner, { backgroundColor: colors.error + '22' }]}>
          <Text style={[styles.errorText, { color: colors.error }]}>{error}</Text>
        </View>
      )}

      {rel?.iMutedThem ? (
        <View style={[styles.muteBanner, { backgroundColor: colors.warning + '18' }]}>
          <Text style={[styles.muteBannerText, { color: colors.textSecondary }]}>
            Muted — their new messages stay hidden and won’t add to your unread count.
          </Text>
        </View>
      ) : null}

      <View style={styles.listWrap}>
        <FlatList
          ref={listRef}
          style={styles.list}
          data={messages}
          keyExtractor={(item) => item.id}
          renderItem={renderMessage}
          contentContainerStyle={[
            styles.listContent,
            messages.length === 0 && styles.emptyList,
          ]}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode={Platform.OS === 'ios' ? 'interactive' : 'on-drag'}
          onScroll={handleListScroll}
          scrollEventThrottle={16}
          onContentSizeChange={handleContentSizeChange}
          showsVerticalScrollIndicator={false}
          onStartReached={hasMore ? loadMore : undefined}
          onStartReachedThreshold={0.3}
          onScrollToIndexFailed={handleScrollToIndexFailed}
          ListEmptyComponent={
            <View style={styles.emptyWrap}>
              <Ionicons name="chatbubble-ellipses-outline" size={48} color={colors.textTertiary} />
              <Text style={[styles.emptyText, { color: colors.textTertiary }]}>
                Say hello! 👋
              </Text>
            </View>
          }
        />

        {showScrollToBottom ? (
          <TouchableOpacity
            onPress={() => scrollToBottom(true)}
            style={[
              styles.scrollToBottomBtn,
              {
                backgroundColor: colors.surface,
                borderColor: colors.borderLight,
                shadowColor: colors.black,
              },
            ]}
            activeOpacity={0.88}
            accessibilityRole="button"
            accessibilityLabel="Scroll to latest messages"
          >
            <Ionicons name="chevron-down" size={22} color={colors.primary} />
          </TouchableOpacity>
        ) : null}
      </View>

      <ChatMessageComposer
        value={draft}
        onChangeText={setDraft}
        onSend={handleSend}
        sending={sending}
        disabled={Boolean(composerBlockedMessage)}
        bottomInset={insets.bottom}
        keyboardVisible={keyboardVisible}
        blockedMessage={composerBlockedMessage}
        replyPreview={
          replyTo
            ? { senderName: replyTo.senderName, text: replyTo.text }
            : null
        }
        onCancelReply={() => setReplyTo(null)}
        inputRef={composerInputRef}
      />
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
  },
  centered: {
    justifyContent: 'center',
    alignItems: 'center',
  },
  headerTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 44,
    minWidth: 0,
    maxWidth: 280,
  },
  headerAvatarWrap: {
    position: 'relative',
    marginRight: Spacing.sm,
  },
  headerAvatarRing: {
    width: 36,
    height: 36,
    borderRadius: 18,
    borderWidth: 2,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerAvatarOnlineDot: {
    position: 'absolute',
    bottom: -1,
    right: -1,
    width: 12,
    height: 12,
    borderRadius: 6,
    borderWidth: 2.5,
    zIndex: 2,
  },
  headerAvatarImage: {
    width: '100%',
    height: '100%',
    borderRadius: 999,
  },
  headerAvatarPlaceholder: {
    width: '100%',
    height: '100%',
    borderRadius: 999,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerAvatarLetter: {
    fontSize: 16,
    fontWeight: '800',
  },
  headerTitleTextWrap: {
    flex: 1,
    minWidth: 0,
    justifyContent: 'center',
  },
  headerNameRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    minWidth: 0,
  },
  headerTitleName: {
    fontSize: FontSize.lg,
    fontWeight: '700',
    flexShrink: 1,
  },
  list: {
    flex: 1,
  },
  listWrap: {
    flex: 1,
    position: 'relative',
  },
  scrollToBottomBtn: {
    position: 'absolute',
    alignSelf: 'center',
    bottom: Spacing.md,
    width: 40,
    height: 40,
    borderRadius: 20,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: 'center',
    justifyContent: 'center',
    ...Platform.select({
      ios: {
        shadowOffset: { width: 0, height: 4 },
        shadowOpacity: 0.12,
        shadowRadius: 8,
      },
      android: {
        elevation: 4,
      },
    }),
  },
  listContent: {
    paddingHorizontal: Spacing.lg,
    paddingTop: Spacing.md,
    paddingBottom: Spacing.xl,
  },
  emptyList: {
    flex: 1,
  },
  emptyWrap: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    gap: Spacing.md,
    paddingBottom: 40,
  },
  emptyText: {
    fontSize: FontSize.md,
    fontWeight: '600',
  },
  errorBanner: {
    paddingHorizontal: Spacing.lg,
    paddingVertical: Spacing.sm,
  },
  muteBanner: {
    paddingHorizontal: Spacing.lg,
    paddingVertical: Spacing.sm,
  },
  muteBannerText: {
    fontSize: FontSize.sm,
    lineHeight: 18,
    textAlign: 'center',
  },
  errorText: {
    fontSize: FontSize.sm,
    fontWeight: '600',
    textAlign: 'center',
  },
});
