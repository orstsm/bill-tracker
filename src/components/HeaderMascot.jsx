import { useLayoutEffect, useRef } from 'react';
import '../billy-walk.css';
import asleepImage from '../assets/mascot/billy-asleep.webp';
import earImage from '../assets/mascot/billy-ear.webp';
import tailImage from '../assets/mascot/billy-tail.webp';
import usePageShown from '../hooks/usePageShown';

const Picture = ({ src, className }) => <img className={className} src={src} alt="" draggable="false" />;

function Leg({ side }) {
  return (
    <span className={`billy-leg is-${side}`}>
      <i className="billy-part billy-shin" />
      <i className="billy-part billy-thigh" />
    </span>
  );
}

function Walker({ children, coin = false }) {
  return (
    <span className="billy-go">
      <span className="billy billy-walker">
        <span className="billy-turn">
          <span className="billy-sigh">
            <Leg side="far-hind" />
            <Leg side="far-front" />
            <span className="billy-bob">
              <i className="billy-part billy-wag" />
              <span className="billy-happy">
                <i className="billy-part billy-body" />
                <span className="billy-nose">
                  <i className="billy-part billy-head" />
                  {coin && <b className="billy-coin billy-held">₱</b>}
                </span>
              </span>
              {!coin && <i className="billy-part billy-sad" />}
            </span>
            <Leg side="near-hind" />
            <Leg side="near-front" />
          </span>
          {children}
        </span>
      </span>
    </span>
  );
}

// Bills: walks the bill across and back, then stops for a long, tired sigh.
function DeliveryWalk() {
  return <Walker><span className="billy-puff"><i /><i /><i /></span></Walker>;
}

// Activity: walks after a rolling peso, picks it up and carries it home.
function CoinFetch() {
  return (
    <>
      <span className="billy-coin-go"><span className="billy-toss"><b className="billy-coin">₱</b></span></span>
      <Walker coin />
    </>
  );
}

// Notes: stands by a page and nods along while three lines are written on it.
function NoteTaking() {
  return <Walker><span className="billy-page"><i /><i /><i /></span></Walker>;
}

function Cog({ side }) {
  return (
    <svg className={`billy-cog is-${side}`} viewBox="0 0 24 24" fill="currentColor">
      <path fillRule="evenodd" d="M10 0h4l.6 3.2 2.2.9 2.7-1.9 2.8 2.8-1.9 2.7.9 2.2L24.5 10v4l-3.2.6-.9 2.2 1.9 2.7-2.8 2.8-2.7-1.9-2.2.9L14 24.5h-4l-.6-3.2-2.2-.9-2.7 1.9-2.8-2.8 1.9-2.7-.9-2.2L-.5 14v-4l3.2-.6.9-2.2L1.7 4.5 4.5 1.7l2.7 1.9 2.2-.9zM12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8z" />
    </svg>
  );
}

// Settings: naps on a board that rolls over and back on two gears.
function SleepyRide() {
  return (
    <span className="billy-go">
      <span className="billy billy-rider">
        <Cog side="left" />
        <Cog side="right" />
        <span className="billy-board" />
        <span className="billy-nap">
          <Picture className="billy-tail" src={tailImage} />
          <Picture src={asleepImage} />
          <Picture className="billy-ear" src={earImage} />
        </span>
        <span className="billy-snooze"><b>Z</b><b>Z</b><b>Z</b></span>
      </span>
    </span>
  );
}

const SCENES = { walk: DeliveryWalk, write: NoteTaking, coin: CoinFetch, ride: SleepyRide };
const STEP_PX = 17.13;
const COIN_SCENE_SCALE = 0.86;

// The distance depends on the phone, so he takes as many whole steps as fit.
// Measured once, at rest, just before he sets off.
function setSteps(mascot, scene) {
  const stepLength = scene === 'coin' ? STEP_PX * COIN_SCENE_SCALE : STEP_PX;
  const distance = mascot.querySelector('.billy-go').offsetWidth;
  mascot.style.setProperty('--steps', Math.max(1, Math.round(distance / stepLength)));
}

// Each step of a scene starts when the animation of the step before it ends.
// Never queue two animations on one element: Safari draws only the last of them.
const NEXT_STEP = {
  walk: {
    'billy-ready': 'out', 'billy-out': 'turn', 'billy-face-left': 'home', 'billy-home': 'face',
    'billy-face-right': 'sigh', 'billy-sigh': 'done',
  },
  write: { 'billy-ready': 'write', 'billy-nod': 'done' },
  coin: {
    'billy-ready': 'out', 'billy-out': 'catch', 'billy-catch': 'turn', 'billy-face-left': 'home', 'billy-home': 'face',
    'billy-face-right': 'drop', 'billy-drop': 'done',
  },
};

function play(mascot, scene) {
  if (scene !== 'ride') {
    setSteps(mascot, scene);
    mascot.dataset.step = 'ready';
    return;
  }
  mascot.classList.remove('is-playing');
  void mascot.offsetWidth; // Lets the browser notice, so the animations start over.
  mascot.classList.add('is-playing');
}

function replay(mascot, scene) {
  if (!mascot.classList.contains('is-playing')) return;
  const isMoving = mascot.getAnimations({ subtree: true }).some(({ playState }) => playState === 'running');
  if (!isMoving) play(mascot, scene);
}

// Decorative only. Each scene plays once when its tab opens, or when tapped, and
// starts and ends in the resting pose. CSS does the moving, so React stays idle.
export default function HeaderMascot({ scene, active = true }) {
  const Scene = SCENES[scene];
  const shown = usePageShown(active);
  const mascotRef = useRef(null);

  useLayoutEffect(() => {
    const mascot = mascotRef.current;
    if (!shown || scene === 'ride') return undefined;
    play(mascot, scene);
    return () => { delete mascot.dataset.step; };
  }, [shown, scene]);

  const handleAnimationEnd = ({ animationName }) => {
    const next = NEXT_STEP[scene]?.[animationName];
    if (next) mascotRef.current.dataset.step = next;
  };

  return (
    <span
      ref={mascotRef}
      className={`header-mascot is-${scene}${shown ? ' is-playing' : ''}`}
      aria-hidden="true"
      onClick={() => replay(mascotRef.current, scene)}
      onAnimationEnd={handleAnimationEnd}
    >
      <Scene />
    </span>
  );
}
