import { useState } from 'react';
import { Image, Pressable } from 'react-native';

type Props = { uri: string; name: string; onPress: () => void };

/** A photo as wide as its place, in its own shape. A tap opens it in the phone's viewer, to zoom. */
export function FilePhoto({ uri, name, onPress }: Props) {
  const [ratio, setRatio] = useState(4 / 3);
  return (
    <Pressable accessibilityRole="imagebutton" accessibilityLabel={name} onPress={onPress}>
      <Image
        source={{ uri }}
        style={{ width: '100%', aspectRatio: ratio }}
        resizeMode="contain"
        onLoad={({ nativeEvent: { source } }) => setRatio(source.width / source.height)}
      />
    </Pressable>
  );
}
