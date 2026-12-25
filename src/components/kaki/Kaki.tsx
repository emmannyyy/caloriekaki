import { memo, useContext, useId } from 'react';
import { Figure, KakiMotion, useAppInFront, useReduceMotion } from './Figure';
import { buildFace, buildScene, type Scene } from './scene';
import { flatten } from './svg';
import type { KakiProps } from './types';

// Drawings only depend on a few words, so a grid of Kakis shares them.
const drawn = new Map<string, Scene>();
const KEEP = 60;
const REST_SECONDS = 20;

function sceneFor({ pose = 'idle', mood, stage = 'athlete', outfit, accessory, pet, background, vibe, face, silhouette, size }: KakiProps): Scene {
  const small = !!face && size <= 48;
  const key = [face ? 'face' : '', pose, mood, stage, outfit, accessory, pet, background, vibe, silhouette, small].join();
  let scene = drawn.get(key);
  if (!scene) {
    scene = face
      ? buildFace({ pose, mood, stage, outfit, small })
      : buildScene({ pose, mood, stage, outfit, accessory, pet, background, vibe });
    if (silhouette) scene = { ...scene, parts: flatten(scene.parts) as Scene['parts'] };
    if (drawn.size >= KEEP) drawn.delete(drawn.keys().next().value as string);
    drawn.set(key, scene);
  }
  return scene;
}

/**
 * Kaki the otter coach. One character everywhere; pose, mood, stage and outfit all mix.
 * Hidden from screen readers: the words next to Kaki carry the meaning.
 */
export const Kaki = memo(function Kaki(props: KakiProps) {
  const id = `kaki${useId().replace(/\W/g, '')}`;
  const wantsMotion = !!props.animated && !props.silhouette;
  const reduce = useReduceMotion(wantsMotion);
  const onScreen = useContext(KakiMotion);
  const inFront = useAppInFront(wantsMotion);
  return (
    <Figure
      scene={sceneFor(props)}
      size={props.size}
      id={id}
      animated={wantsMotion && reduce === false}
      running={onScreen && inFront}
      rest={props.rest ?? REST_SECONDS}
    />
  );
});
