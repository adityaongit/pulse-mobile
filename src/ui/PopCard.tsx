import { Pressable, type PressableProps } from "react-native";
import Animated from "react-native-reanimated";
import { POP_IN } from "./motion";

const AnimatedPressable = Animated.createAnimatedComponent(Pressable);

/**
 * A dialog's card inside a native fade <Modal>: the Pressable it replaces, scaling in as it arrives (spec §2.7 "Info
 * card open"). The modal's own fade carries the opacity.
 */
export function PopCard(props: PressableProps) {
  return <AnimatedPressable entering={POP_IN} {...props} />;
}
