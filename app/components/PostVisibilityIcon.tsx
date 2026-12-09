import React, { memo } from 'react';
import { Ionicons } from '@expo/vector-icons';
import type { PostVisibility } from '../types/database';
import { SocialLabels } from '../constants/socialLabels';

type PostVisibilityIconProps = {
  visibility?: PostVisibility;
  color: string;
  size?: number;
};

function PostVisibilityIconComponent({ visibility = 'public', color, size = 13 }: PostVisibilityIconProps) {
  const iconName =
    visibility === 'public'
      ? 'globe-outline'
      : visibility === 'followers'
        ? 'people-outline'
        : 'lock-closed-outline';

  const label =
    visibility === 'public' ? 'Public' : visibility === 'followers' ? SocialLabels.hookedOnly : 'Only you';

  return <Ionicons name={iconName} size={size} color={color} accessibilityLabel={label} />;
}

export const PostVisibilityIcon = memo(PostVisibilityIconComponent);
