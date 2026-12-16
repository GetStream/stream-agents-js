// The basic catalog's components, drawn natively in the AI components' spacing, radii, type and
// colors.
import type { A2UIComponents } from './types';
import { Button } from './Button';
import { CheckBox } from './CheckBox';
import { ChoicePicker } from './ChoicePicker';
import { DateTimeInput } from './DateTimeInput';
import { Slider } from './Slider';
import { TextField } from './TextField';
import { Card } from './Card';
import { Column, Row } from './Flex';
import { List } from './List';
import { Modal } from './Modal';
import { Tabs } from './Tabs';
import { AudioPlayer, ImageComponent, Video } from './media/MediaComponents';
import { Icon } from './Icon';
import { Divider } from './Divider';
import { Text } from './Text';

/** The views of the basic catalog's components, by their A2UI type. */
export const A2UI_BASIC_COMPONENTS: A2UIComponents = {
  AudioPlayer,
  Button,
  Card,
  CheckBox,
  ChoicePicker,
  Column,
  DateTimeInput,
  Divider,
  Icon,
  Image: ImageComponent,
  List,
  Modal,
  Row,
  Slider,
  Tabs,
  Text,
  TextField,
  Video,
};
