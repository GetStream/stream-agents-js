import { Image, type ImageLoadEvent, StyleSheet, View } from 'react-native';

import { useAgentTheme } from '../../theme/context';
import { PHOTO_RADIUS } from './photoStyles';

type PhotoProps = {
  readonly onLoad?: ((event: ImageLoadEvent) => void) | undefined;
  readonly uri: string | undefined;
};

/** A photo that fills the card around it, cropped to it, with its hairline over it. */
export const Photo = ({ onLoad, uri }: PhotoProps) => {
  const { colors, message } = useAgentTheme();
  return (
    <>
      <Image
        accessibilityIgnoresInvertColors
        onLoad={onLoad}
        resizeMethod="resize"
        resizeMode="cover"
        source={{ uri }}
        style={[StyleSheet.absoluteFill, styles.image, message?.media?.image]}
      />
      <View
        style={[
          StyleSheet.absoluteFill,
          styles.border,
          { borderColor: colors.borderCoreOpacitySubtle },
        ]}
      />
    </>
  );
};

const styles = StyleSheet.create({
  border: { borderRadius: PHOTO_RADIUS, borderWidth: 1 },
  image: { borderRadius: PHOTO_RADIUS },
});
