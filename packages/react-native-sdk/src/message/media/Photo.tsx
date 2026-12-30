import { Image, type ImageLoadEvent, StyleSheet, View } from 'react-native';

import { useAgentTheme } from '../../theme/context';
import { PHOTO_RADIUS } from './photoStyles';

type PhotoProps = {
  readonly onError?: (() => void) | undefined;
  readonly onLoad?: ((event: ImageLoadEvent) => void) | undefined;
  readonly uri: string | undefined;
};

export const Hairline = () => {
  const { colors } = useAgentTheme();
  return (
    <View
      pointerEvents="none"
      style={[
        StyleSheet.absoluteFill,
        styles.border,
        { borderColor: colors.borderCoreOpacitySubtle },
      ]}
    />
  );
};

/** A photo that fills the card around it, cropped to it, with its hairline over it. */
export const Photo = ({ onError, onLoad, uri }: PhotoProps) => {
  const { message } = useAgentTheme();
  return (
    <>
      <Image
        accessibilityIgnoresInvertColors
        onError={onError}
        onLoad={onLoad}
        resizeMethod="resize"
        resizeMode="cover"
        source={{ uri }}
        style={[StyleSheet.absoluteFill, styles.image, message?.media?.image]}
      />
      <Hairline />
    </>
  );
};

const styles = StyleSheet.create({
  border: { borderRadius: PHOTO_RADIUS, borderWidth: 1 },
  image: { borderRadius: PHOTO_RADIUS },
});
