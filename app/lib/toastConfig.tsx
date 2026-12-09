import type { ToastConfig } from 'react-native-toast-message';
import { CollectionAddedToast } from '../components/CollectionAddedToast';
import { CopiedToast } from '../components/CopiedToast';

export const toastConfig: ToastConfig = {
  collectionAdded: (props) => <CollectionAddedToast {...props} />,
  copied: (props) => <CopiedToast {...props} />,
};
