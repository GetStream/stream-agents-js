import * as skia from '@shopify/react-native-skia';
import * as victory from 'victory-native';

export type ChartLibraries = {
  skia: typeof skia;
  victory: typeof victory;
};

/** `victory-native` and Skia, which draw charts. */
export const chartLibraries: ChartLibraries = { skia, victory };
