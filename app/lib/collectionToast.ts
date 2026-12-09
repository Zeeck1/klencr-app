import Toast from 'react-native-toast-message';
import { SocialLabels } from '../constants/socialLabels';

export function showAddedToCollectionsToast(): void {
  Toast.show({
    type: 'collectionAdded',
    text1: SocialLabels.addedToCollections,
    position: 'bottom',
    bottomOffset: 96,
    visibilityTime: 2200,
  });
}
