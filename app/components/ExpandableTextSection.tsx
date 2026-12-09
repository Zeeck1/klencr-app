import React, { useCallback } from 'react';
import {
  Pressable,
  Text,
  View,
  StyleSheet,
  type StyleProp,
  type TextStyle,
  type ViewStyle,
} from 'react-native';

export type ExpandableTextSectionProps = {
  /** Show See more / allow expand when overflow was detected or already expanded. */
  expandable: boolean;
  expanded: boolean;
  onToggle: () => void;
  children: React.ReactNode;
  linkStyle?: StyleProp<TextStyle>;
  linkContainerStyle?: StyleProp<ViewStyle>;
  seeMoreLabel?: string;
  seeLessLabel?: string;
  /**
   * Set while this section handles a press so a parent card press does not fire on the same tap.
   */
  blockSiblingPressRef?: React.MutableRefObject<boolean>;
  /** Capture taps before a parent scroll view (e.g. video scroll FlatList). */
  captureTouches?: boolean;
  /**
   * `text` — question body and See more label both toggle expand.
   * `all` — body + See more label toggle together (e.g. video scroll overlay).
   * `link` — only the See more / See less label toggles (keeps body scroll/links interactive).
   */
  pressTarget?: 'text' | 'all' | 'link';
};

export function ExpandableTextSection({
  expandable,
  expanded,
  onToggle,
  children,
  linkStyle,
  linkContainerStyle,
  seeMoreLabel = 'See more',
  seeLessLabel = 'See less',
  blockSiblingPressRef,
  captureTouches = false,
  pressTarget = 'text',
}: ExpandableTextSectionProps) {
  const onPressIn = useCallback(() => {
    if (blockSiblingPressRef) blockSiblingPressRef.current = true;
  }, [blockSiblingPressRef]);

  const onPressOut = useCallback(() => {
    if (!blockSiblingPressRef) return;
    setTimeout(() => {
      blockSiblingPressRef.current = false;
    }, 120);
  }, [blockSiblingPressRef]);

  const handlePress = useCallback(() => {
    onToggle();
  }, [onToggle]);

  const containerStyle = [{ overflow: 'visible' as const }, linkContainerStyle];

  if (!expandable) {
    return <View style={containerStyle}>{children}</View>;
  }

  if (pressTarget === 'link') {
    return (
      <View style={containerStyle}>
        {children}
        <Pressable
          onPressIn={onPressIn}
          onPressOut={onPressOut}
          onPress={handlePress}
          accessibilityRole="button"
          accessibilityLabel={expanded ? seeLessLabel : seeMoreLabel}
          hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
          style={styles.linkBtnHit}
        >
          <Text style={linkStyle}>{expanded ? seeLessLabel : seeMoreLabel}</Text>
        </Pressable>
      </View>
    );
  }

  if (pressTarget === 'text') {
    return (
      <View style={containerStyle}>
        <Pressable
          onPressIn={onPressIn}
          onPressOut={onPressOut}
          onPress={handlePress}
          accessibilityRole="button"
          accessibilityLabel={expanded ? seeLessLabel : seeMoreLabel}
          style={({ pressed }) => [styles.pressableClipSafe, pressed ? { opacity: 0.92 } : null]}
        >
          {children}
        </Pressable>
        <Pressable
          onPressIn={onPressIn}
          onPressOut={onPressOut}
          onPress={handlePress}
          accessibilityRole="button"
          accessibilityLabel={expanded ? seeLessLabel : seeMoreLabel}
          hitSlop={{ top: 6, bottom: 6, left: 4, right: 4 }}
        >
          <Text style={linkStyle}>{expanded ? seeLessLabel : seeMoreLabel}</Text>
        </Pressable>
      </View>
    );
  }

  return (
    <Pressable
      onPressIn={onPressIn}
      onPressOut={onPressOut}
      onPress={handlePress}
      onStartShouldSetResponder={captureTouches ? () => true : undefined}
      accessibilityRole="button"
      accessibilityLabel={expanded ? seeLessLabel : seeMoreLabel}
      style={({ pressed }) => [linkContainerStyle, pressed ? { opacity: 0.92 } : null]}
    >
      {children}
      <Text style={linkStyle} accessibilityElementsHidden importantForAccessibility="no">
        {expanded ? seeLessLabel : seeMoreLabel}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  pressableClipSafe: {
    overflow: 'visible',
    alignSelf: 'stretch',
  },
  linkBtnHit: {
    alignSelf: 'flex-start',
  },
});