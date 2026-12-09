import React, { useCallback, useRef } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  StyleSheet,
  Platform,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import Swipeable, {
  type SwipeableMethods,
} from 'react-native-gesture-handler/ReanimatedSwipeable';
import { format, isToday, isYesterday } from 'date-fns';
import { directChatMessageTextStyle } from '../lib/multilingualText';
import type { MessageRow } from '../lib/chatService';
import { BorderRadius, FontSize, Spacing } from '../constants/theme';
import type { ThemeColors } from '../constants/theme';

function formatMessageTime(dateStr: string): string {
  try {
    const date = new Date(dateStr);
    if (isToday(date)) return format(date, 'h:mm a');
    if (isYesterday(date)) return 'Yesterday ' + format(date, 'h:mm a');
    return format(date, 'MMM d, h:mm a');
  } catch {
    return dateStr;
  }
}

export type ChatReplyTarget = {
  id: string;
  text: string;
  senderId: string;
  senderName: string;
};

type ChatMessageBubbleProps = {
  message: MessageRow;
  mine: boolean;
  colors: ThemeColors;
  replyPreview?: { text: string; senderName: string; messageId: string } | null;
  highlighted?: boolean;
  onReply: (target: ChatReplyTarget) => void;
  onPressReplyQuote?: (messageId: string) => void;
  onLongPress: (message: MessageRow) => void;
  onSwipeOpen: (ref: SwipeableMethods) => void;
  replySenderName: (senderId: string) => string;
};

export function ChatMessageBubble({
  message,
  mine,
  colors,
  replyPreview,
  highlighted = false,
  onReply,
  onPressReplyQuote,
  onLongPress,
  onSwipeOpen,
  replySenderName,
}: ChatMessageBubbleProps) {
  const swipeRef = useRef<SwipeableMethods | null>(null);
  const isOptimistic = message.id.startsWith('optimistic-');
  const isRead = mine && !isOptimistic && message.read_at != null;

  const triggerReply = useCallback(() => {
    if (isOptimistic) return;
    swipeRef.current?.close();
    onReply({
      id: message.id,
      text: message.text,
      senderId: message.sender_id,
      senderName: replySenderName(message.sender_id),
    });
  }, [isOptimistic, message, onReply, replySenderName]);

  const renderReplyActions = useCallback(
    () => (
      <View style={[styles.actionWrap, mine ? styles.actionWrapMine : styles.actionWrapThem]}>
        <TouchableOpacity
          activeOpacity={0.85}
          onPress={triggerReply}
          style={[styles.replyAction, { backgroundColor: colors.primary }]}
          accessibilityRole="button"
          accessibilityLabel="Reply to message"
        >
          <Ionicons name="arrow-undo" size={20} color={colors.white} />
        </TouchableOpacity>
      </View>
    ),
    [colors.primary, colors.white, mine, triggerReply],
  );

  const bubbleContent = (
    <>
      {replyPreview ? (
        <TouchableOpacity
          activeOpacity={0.75}
          onPress={() => onPressReplyQuote?.(replyPreview.messageId)}
          style={[
            styles.quoteBlock,
            {
              borderLeftColor: mine ? 'rgba(255,255,255,0.55)' : colors.primary,
              backgroundColor: mine ? 'rgba(255,255,255,0.12)' : colors.primary + '12',
            },
          ]}
          accessibilityRole="button"
          accessibilityLabel={`Jump to message from ${replyPreview.senderName}`}
        >
          <Text
            style={[
              styles.quoteName,
              { color: mine ? 'rgba(255,255,255,0.92)' : colors.primary },
            ]}
            numberOfLines={1}
          >
            {replyPreview.senderName}
          </Text>
          <Text
            style={[
              styles.quoteText,
              { color: mine ? 'rgba(255,255,255,0.82)' : colors.textSecondary },
            ]}
            numberOfLines={2}
          >
            {replyPreview.text}
          </Text>
        </TouchableOpacity>
      ) : null}

      <Text
        selectable
        style={directChatMessageTextStyle([
          styles.bubbleText,
          { color: mine ? colors.white : colors.text },
        ])}
      >
        {message.text}
      </Text>

      <View style={styles.metaRow}>
        <Text
          style={[
            styles.bubbleMeta,
            { color: mine ? 'rgba(255,255,255,0.85)' : colors.textTertiary },
          ]}
        >
          {isOptimistic ? 'Sending\u2026' : formatMessageTime(message.created_at)}
        </Text>
        {mine ? (
          <View style={styles.receiptIcon}>
            {isOptimistic ? (
              <Ionicons name="time-outline" size={12} color="rgba(255,255,255,0.7)" />
            ) : isRead ? (
              <Ionicons name="eye" size={12} color="rgba(255,255,255,0.95)" />
            ) : (
              <Ionicons name="checkmark" size={12} color="rgba(255,255,255,0.7)" />
            )}
          </View>
        ) : null}
      </View>
    </>
  );

  const swipeHint = mine ? 'Swipe left to reply.' : 'Swipe right to reply.';

  const bubble = (
    <TouchableOpacity
      activeOpacity={0.85}
      onLongPress={() => onLongPress(message)}
      delayLongPress={300}
      accessibilityRole="button"
      accessibilityLabel={`Message. ${swipeHint} Long press for options.`}
      style={[
        styles.bubble,
        mine
          ? { backgroundColor: colors.primary, borderBottomRightRadius: 6 }
          : {
              backgroundColor: colors.surfaceElevated,
              borderWidth: 1,
              borderColor: colors.borderLight,
              borderBottomLeftRadius: 6,
            },
        highlighted && {
          borderWidth: 2,
          borderColor: mine ? 'rgba(255,255,255,0.65)' : colors.primary,
        },
        isOptimistic && { opacity: 0.7 },
      ]}
    >
      {bubbleContent}
    </TouchableOpacity>
  );

  const messageCard = (
    <View style={[styles.slidingRow, mine ? styles.slidingRowMe : styles.slidingRowThem]}>
      <View style={styles.bubbleShell}>{bubble}</View>
    </View>
  );

  if (isOptimistic) {
    return (
      <View style={styles.bubbleRow}>
        {messageCard}
      </View>
    );
  }

  return (
    <View style={styles.bubbleRow}>
      <Swipeable
        ref={swipeRef}
        friction={1}
        containerStyle={styles.swipeOuter}
        childrenContainerStyle={styles.swipeChild}
        {...(mine
          ? {
              renderRightActions: renderReplyActions,
              rightThreshold: 56,
              overshootRight: false,
            }
          : {
              renderLeftActions: renderReplyActions,
              leftThreshold: 56,
              overshootLeft: false,
            })}
        onSwipeableWillOpen={() => {
          if (swipeRef.current) onSwipeOpen(swipeRef.current);
        }}
        onSwipeableOpen={triggerReply}
      >
        {messageCard}
      </Swipeable>
    </View>
  );
}

const styles = StyleSheet.create({
  bubbleRow: {
    width: '100%',
    marginBottom: Spacing.md,
  },
  swipeOuter: {
    width: '100%',
  },
  swipeChild: {
    width: '100%',
  },
  slidingRow: {
    width: '100%',
  },
  slidingRowMe: {
    alignItems: 'flex-end',
  },
  slidingRowThem: {
    alignItems: 'flex-start',
  },
  bubbleShell: {
    maxWidth: '88%',
  },
  actionWrap: {
    width: 72,
    justifyContent: 'center',
    alignItems: 'center',
  },
  actionWrapMine: {
    alignItems: 'center',
  },
  actionWrapThem: {
    alignItems: 'center',
  },
  replyAction: {
    width: 42,
    height: 42,
    borderRadius: 21,
    alignItems: 'center',
    justifyContent: 'center',
    ...Platform.select({
      ios: {
        shadowColor: '#000',
        shadowOffset: { width: 0, height: 2 },
        shadowOpacity: 0.12,
        shadowRadius: 4,
      },
      android: {
        elevation: 2,
      },
    }),
  },
  bubble: {
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.sm,
    borderRadius: BorderRadius.lg,
  },
  quoteBlock: {
    borderLeftWidth: 3,
    borderRadius: BorderRadius.sm,
    paddingHorizontal: Spacing.sm,
    paddingVertical: 6,
    marginBottom: Spacing.sm,
  },
  quoteName: {
    fontSize: FontSize.xs,
    fontWeight: '800',
    marginBottom: 2,
  },
  quoteText: {
    fontSize: FontSize.xs,
    lineHeight: 16,
  },
  bubbleText: {
    fontSize: FontSize.md,
    flexShrink: 1,
  },
  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-end',
    marginTop: 4,
  },
  bubbleMeta: {
    fontSize: 10,
    fontWeight: '600',
  },
  receiptIcon: {
    marginLeft: 4,
    justifyContent: 'center',
  },
});
