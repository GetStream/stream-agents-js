// The basic catalog's components, drawn natively in the AI components' spacing, radii, type and
// colors.
import type { A2UIComponents } from './types';
import {
  Button,
  CheckBox,
  ChoicePicker,
  DateTimeInput,
  Slider,
  TextField,
} from './InputComponents';
import { Card, Column, List, Modal, Row, Tabs } from './LayoutComponents';
import { AudioPlayer, Icon, ImageComponent, Video } from './MediaComponents';
import { Divider, Text } from './TextComponents';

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
