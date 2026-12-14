// components/DraggableFloatingButton.tsx
import React, { useEffect, useRef } from "react";
import {
  Animated,
  PanResponder,
  Platform,
  StyleProp,
  StyleSheet,
  useWindowDimensions,
  ViewStyle,
} from "react-native";
import * as Haptics from "expo-haptics";
import { useSafeAreaInsets } from "react-native-safe-area-context";

interface DraggableFloatingButtonProps {
  children: React.ReactNode;
  onPress: () => void;
  size?: number;
  initialBottomOffset?: number; // Distance from bottom edge initially
  initialSide?: "left" | "right";
  style?: StyleProp<ViewStyle>;
  edgeMargin?: number;
}

export function DraggableFloatingButton({
  children,
  onPress,
  size = 56,
  initialBottomOffset,
  initialSide = "right",
  style,
  edgeMargin = 16,
}: DraggableFloatingButtonProps) {
  const { width, height } = useWindowDimensions();
  const insets = useSafeAreaInsets();

  const tabMargin = insets.bottom > 0 ? insets.bottom + 8 : Platform.OS === "android" ? 18 : 12;
  const bottomBarHeight = 64;
  const minY = insets.top + 16;
  const maxY = height - tabMargin - bottomBarHeight - size - 14;

  const leftSnapX = edgeMargin + insets.left;
  const rightSnapX = width - size - edgeMargin - insets.right;

  const defaultY = initialBottomOffset !== undefined
    ? height - initialBottomOffset - size
    : maxY;

  const defaultX = initialSide === "left" ? leftSnapX : rightSnapX;

  const pan = useRef(new Animated.ValueXY({ x: defaultX, y: defaultY })).current;
  const scale = useRef(new Animated.Value(1)).current;
  const currentPos = useRef({ x: defaultX, y: defaultY });
  const isDragging = useRef(false);
  const onPressRef = useRef(onPress);
  onPressRef.current = onPress;
  const boundsRef = useRef({ width, height, size, minY, maxY, leftSnapX, rightSnapX });
  boundsRef.current = { width, height, size, minY, maxY, leftSnapX, rightSnapX };

  useEffect(() => {
    const id = pan.addListener((value) => {
      currentPos.current = value;
    });
    return () => {
      pan.removeListener(id);
    };
  }, [pan]);

  // Adjust on screen orientation / dimension changes
  useEffect(() => {
    const clampedY = Math.max(minY, Math.min(maxY, currentPos.current.y));
    const targetX = currentPos.current.x < width / 2 ? leftSnapX : rightSnapX;
    Animated.spring(pan, {
      toValue: { x: targetX, y: clampedY },
      useNativeDriver: false,
      friction: 7,
      tension: 40,
    }).start();
  }, [width, height, minY, maxY, leftSnapX, rightSnapX]);

  const panResponder = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: (_, gestureState) => {
        return Math.abs(gestureState.dx) > 3 || Math.abs(gestureState.dy) > 3;
      },
      onPanResponderGrant: () => {
        isDragging.current = false;
        pan.setOffset({
          x: currentPos.current.x,
          y: currentPos.current.y,
        });
        pan.setValue({ x: 0, y: 0 });

        Animated.spring(scale, {
          toValue: 1.08,
          useNativeDriver: false,
          friction: 5,
        }).start();
      },
      onPanResponderMove: (_, gestureState) => {
        if (Math.hypot(gestureState.dx, gestureState.dy) > 6) {
          if (!isDragging.current) {
            isDragging.current = true;
            Haptics.selectionAsync().catch(() => {});
          }
        }
        pan.setValue({
          x: gestureState.dx,
          y: gestureState.dy,
        });
      },
      onPanResponderRelease: (_, gestureState) => {
        pan.flattenOffset();

        Animated.spring(scale, {
          toValue: 1,
          useNativeDriver: false,
          friction: 6,
        }).start();

        const distanceMoved = Math.hypot(gestureState.dx, gestureState.dy);
        const {
          width: bWidth,
          size: bSize,
          minY: bMinY,
          maxY: bMaxY,
          leftSnapX: bLeft,
          rightSnapX: bRight,
        } = boundsRef.current;

        if (distanceMoved < 7) {
          // Tap event
          Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
          onPressRef.current();
          // Restore position to nearest edge just in case
          const targetX = currentPos.current.x < (bWidth - bSize) / 2 ? bLeft : bRight;
          const targetY = Math.max(bMinY, Math.min(bMaxY, currentPos.current.y));
          Animated.spring(pan, {
            toValue: { x: targetX, y: targetY },
            useNativeDriver: false,
            friction: 7,
            tension: 40,
          }).start();
        } else {
          // Drag finished -> snap to left or right edge + clamp Y
          Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
          const targetX = currentPos.current.x < (bWidth - bSize) / 2 ? bLeft : bRight;
          const targetY = Math.max(bMinY, Math.min(bMaxY, currentPos.current.y));

          Animated.spring(pan, {
            toValue: { x: targetX, y: targetY },
            useNativeDriver: false,
            friction: 6,
            tension: 40,
          }).start();
        }
      },
      onPanResponderTerminate: () => {
        pan.flattenOffset();
        Animated.spring(scale, {
          toValue: 1,
          useNativeDriver: false,
          friction: 6,
        }).start();
        const {
          width: bWidth,
          size: bSize,
          minY: bMinY,
          maxY: bMaxY,
          leftSnapX: bLeft,
          rightSnapX: bRight,
        } = boundsRef.current;
        const targetX = currentPos.current.x < (bWidth - bSize) / 2 ? bLeft : bRight;
        const targetY = Math.max(bMinY, Math.min(bMaxY, currentPos.current.y));
        Animated.spring(pan, {
          toValue: { x: targetX, y: targetY },
          useNativeDriver: false,
          friction: 7,
          tension: 40,
        }).start();
      },
    })
  ).current;

  return (
    <Animated.View
      {...panResponder.panHandlers}
      style={[
        styles.buttonContainer,
        {
          width: size,
          height: size,
          borderRadius: size / 2,
          transform: [
            { translateX: pan.x },
            { translateY: pan.y },
            { scale },
          ],
        },
        style,
      ]}
    >
      {children}
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  buttonContainer: {
    position: "absolute",
    top: 0,
    left: 0,
    zIndex: 999,
    alignItems: "center",
    justifyContent: "center",
    elevation: 8,
  },
});
