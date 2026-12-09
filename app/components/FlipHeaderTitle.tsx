import { APP_NAME } from '../constants/appBranding';
import { Image } from 'expo-image';

const HEADER_LOGO = require('../../assets/images/Flip-logo.png');

/** Feed / tab header logo. */
export function FlipHeaderTitle() {
  return (
    <Image
      source={HEADER_LOGO}
      style={{ height: 52, width: 52 }}
      contentFit="contain"
      accessibilityRole="header"
      accessibilityLabel={APP_NAME}
    />
  );
}
