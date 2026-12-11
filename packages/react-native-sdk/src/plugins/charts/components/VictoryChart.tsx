import React, { useState } from 'react';
import { Platform, View } from 'react-native';

import { PieLegend } from './PieLegend';

import { primitives } from '../../../internal/tokens';
import type { ChartLibraries } from '../chartLibraries';
import type { ChartSpec } from '../types';
import { formatTimeLabel } from '../utils/format-time-label';

let axisFont: ReturnType<ChartLibraries['skia']['matchFont']> | undefined;

// Matched once, on the first chart drawn, rather than when the module loads: Skia is optional.
const fontOf = ({ matchFont }: ChartLibraries['skia']) =>
  (axisFont ??= matchFont({
    fontFamily: Platform.select({
      ios: 'Helvetica',
      android: 'sans-serif',
      default: 'serif',
    }),
    fontSize: primitives.typographyFontSizeXxs,
    fontWeight: 'normal',
    fontStyle: 'normal',
  }));

export type VictoryChartProps = {
  libraries: ChartLibraries;
  spec: ChartSpec;
  width?: number;
  height?: number;
};

const DEFAULT_HEIGHT = 260;
const DEFAULT_WIDTH = 225;
/** Room the y axis' labels take, left of the plot. */
const Y_AXIS_WIDTH = 30;
/** The share of each bar's slot left empty between bars. */
const BAR_GAP = 0.33;
/** The most characters an x label shows before it is cut. */
const MAX_LABEL_LENGTH = 16;
/** About how wide one character of an axis label is, against its font size. */
const CHARACTER_WIDTH = 0.6;

export const VictoryChart = (props: VictoryChartProps) => {
  const {
    libraries,
    spec,
    height = DEFAULT_HEIGHT,
    width = DEFAULT_WIDTH,
  } = props;
  const { LinearGradient, vec } = libraries.skia;
  const { Area, Bar, CartesianChart, Line, Pie, PolarChart, Scatter } =
    libraries.victory;
  const font = fontOf(libraries.skia);
  // The chart fills its row: bars are laid out on the width it was given room for.
  const [laidOutWidth, setLaidOutWidth] = useState<number>();

  if (spec.type === 'pie') {
    if (!spec?.data.length) return null;
    return (
      <>
        <View style={{ height, width: '100%' }}>
          <PolarChart
            labelKey={'dimension'}
            valueKey={'value'}
            colorKey={'color'}
            data={spec.data}
          >
            <Pie.Chart />
          </PolarChart>
        </View>
        <PieLegend items={spec.data} />
      </>
    );
  }

  // Group by color into series
  const seriesNames = Array.from(
    new Set(spec.data.map((d) => d.color ?? 'series')),
  );
  const yKeys = seriesNames.map((_name, idx) => `y${idx}` as const);

  let minY = 0;

  // Normalize data into one row per x, with columns y0,y1,... for each series

  const rowsMap = new Map<string | number, Record<string, any>>();
  for (const s of seriesNames) {
    const keyIndex = seriesNames.indexOf(s);
    const yKey = yKeys[keyIndex];
    if (yKey) {
      for (const pt of spec.data.filter((d) => (d.color ?? 'series') === s)) {
        const xKey = spec.isTemporalDim
          ? new Date(pt.dimension).getTime()
          : pt.dimension;
        const row = rowsMap.get(xKey) ?? { x: pt.dimension };
        row[yKey] = pt.value;
        minY = Math.min(minY, pt.value);
        rowsMap.set(xKey, row);
      }
    }
  }

  const table = Array.from(rowsMap.values());

  const visibleBars = table.length;

  // Each bar sits in the middle of an equal slot, so the outer ones keep clear of the plot's edges.
  const plotWidth = (laidOutWidth ?? width) - Y_AXIS_WIDTH;
  const slotWidth = plotWidth / Math.max(visibleBars, 1);
  // The padding victory-native stretches the x domain by, which puts the outer points half a slot in.
  const edgePadding =
    visibleBars > 1 ? plotWidth / (2 * (visibleBars - 1)) : slotWidth / 2;

  const maxTickCharCount = spec.isTemporalDim
    ? 3
    : Math.max(
        ...table.map((entry) =>
          typeof entry.x === 'string' ? entry.x.length : String(entry.x).length,
        ),
      );
  const labelLength = Math.min(maxTickCharCount, MAX_LABEL_LENGTH);
  const charWidth = primitives.typographyFontSizeXxs * CHARACTER_WIDTH;

  // A label wider than its slot is turned on its side. A time axis is labelled short (`29 Oct`,
  // `13:45`), so it never is.
  const hasLongLabels =
    labelLength * charWidth > slotWidth &&
    !spec.isNumericDim &&
    !spec.isTemporalDim;
  const times = spec.isTemporalDim
    ? table.map((entry) => new Date(entry.x).getTime())
    : [];
  const timeSpan =
    times.length > 1 ? Math.max(...times) - Math.min(...times) : 0;

  const lowestValue = minY < 0 ? minY - 20 : 0;

  return (
    <View
      style={{ height, width: '100%', marginTop: 12 }}
      onLayout={({ nativeEvent }) => setLaidOutWidth(nativeEvent.layout.width)}
    >
      <CartesianChart
        data={table}
        xKey={'x'}
        yKeys={yKeys}
        domain={{ y: [lowestValue] }}
        domainPadding={{
          left: edgePadding,
          right: edgePadding,
          top: 20,
        }}
        xAxis={{
          font,
          formatXLabel: (label: number | string) => {
            if (spec.isTemporalDim) return formatTimeLabel(label, timeSpan);
            const parsedLabel =
              (typeof label === 'number' ? String(label) : label) ?? '';
            if (parsedLabel.length > MAX_LABEL_LENGTH) {
              return `${parsedLabel.slice(0, MAX_LABEL_LENGTH - 1)}\u2026`;
            }
            return parsedLabel;
          },
          labelRotate: hasLongLabels ? 90 : 0,
          tickCount: visibleBars,
          labelOffset: hasLongLabels ? 0 : 2,
        }}
        yAxis={[{ font }]}
      >
        {({ points, chartBounds }) => (
          <>
            {/* One primitive per series */}
            {yKeys.map((yk) => {
              const pts = (points as Record<string, any[]>)[yk]!;
              switch (spec.type) {
                case 'bar':
                  return (
                    <Bar
                      key={yk}
                      chartBounds={chartBounds}
                      points={pts}
                      barCount={visibleBars}
                      innerPadding={BAR_GAP}
                      roundedCorners={{
                        topLeft: slotWidth * 0.2,
                        topRight: slotWidth * 0.2,
                      }}
                    >
                      <LinearGradient
                        start={vec(0, 0)}
                        end={vec(0, 400)}
                        colors={['#a78bfa', '#a78bfa50']}
                      />
                    </Bar>
                  );
                case 'area':
                  return (
                    <Area
                      key={yk}
                      y0={chartBounds.bottom}
                      points={pts}
                      color={'red'}
                    >
                      <LinearGradient
                        start={vec(0, 0)}
                        end={vec(0, 400)}
                        colors={['#a78bfa', '#a78bfa50']}
                      />
                    </Area>
                  );
                case 'point':
                  return (
                    <Scatter
                      key={yk}
                      points={pts}
                      radius={3}
                      color={'#a78bfa'}
                    />
                  );
                case 'line':
                default:
                  return (
                    <Line
                      key={yk}
                      points={pts}
                      strokeWidth={2}
                      color={'#a78bfa'}
                      connectMissingData={true}
                    />
                  );
              }
            })}
          </>
        )}
      </CartesianChart>
    </View>
  );
};
