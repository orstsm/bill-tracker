import { useEffect, useMemo, useState } from 'react';
import blinkImage from '../assets/mascot/billy-blink.webp';
import mouthsImage from '../assets/mascot/billy-mouths.webp';
import sitImage from '../assets/mascot/billy-sit.webp';
import usePageShown from '../hooks/usePageShown';
import { mouthTiming, planSpeech } from '../lib/speech';

const GREETING = "Hi, I'm Billy!";
const FIRST_WORD_SECONDS = 0.6;
const PAUSE_BETWEEN_TALKS_MS = 5000;

const statusFor = (count) => count > 0
  ? `You have ${count} unpaid bill${count === 1 ? '' : 's'} still on the list.`
  : 'Good job on keeping up with your bills!';

const wordDelay = (seconds) => ({ animationDelay: `${(FIRST_WORD_SECONDS + seconds).toFixed(2)}s` });

function Words({ text, startTimes }) {
  return text.split(' ').map((word, index) => (
    <span key={index} className="billy-word" style={wordDelay(startTimes[index])}>{word}{' '}</span>
  ));
}

// While Home is open, Billy says his line, leaves it up to read, and says it again.
export default function BillyGreeting({ active, compact = false, unpaidCount, onOpenBills }) {
  const shown = usePageShown(active);
  const [speaking, setSpeaking] = useState(true);
  const [arriving, setArriving] = useState(true); // The bubble pops up only the first time.
  const status = statusFor(unpaidCount);
  const greetingWords = GREETING.split(' ').length;
  const speech = useMemo(() => {
    const plan = planSpeech(`${GREETING} ${status}`);
    return { ...plan, timing: mouthTiming(plan) };
  }, [status]);

  useEffect(() => {
    if (!shown) {
      setSpeaking(true);
      setArriving(true);
      return undefined;
    }
    if (speaking) return undefined;
    const timer = window.setTimeout(() => setSpeaking(true), PAUSE_BETWEEN_TALKS_MS);
    return () => window.clearTimeout(timer);
  }, [shown, speaking]);

  const handleAnimationEnd = (event) => {
    if (!event.target.classList.contains('billy-next')) return;
    setSpeaking(false);
    setArriving(false);
  };

  const openBills = (event) => {
    event.currentTarget.blur();
    onOpenBills();
  };

  if (compact) {
    return (
      <button className="billy-compact" type="button" onClick={openBills} aria-label={`${status} Open Bills.`}>
        <img src={sitImage} alt="" draggable="false" />
        <span>{status} <span aria-hidden="true">›</span></span>
      </button>
    );
  }

  return (
    <button
      className={`billy-greeting${shown ? ' is-open' : ''}${shown && speaking ? ' is-speaking' : ''}${shown && arriving ? ' is-arriving' : ''}`}
      type="button"
      onClick={openBills}
      onAnimationEnd={handleAnimationEnd}
      aria-label={`${GREETING} ${status} Open Bills.`}
      style={{ '--speech': `${speech.seconds}s` }}
    >
      <span className="billy-speaker" aria-hidden="true">
        <span className="billy-hop">
          <span className="billy-nod">
            <img src={sitImage} alt="" draggable="false" />
            <img className="billy-eyes" src={blinkImage} alt="" draggable="false" />
            <span className="billy-mouth">
              <img src={mouthsImage} alt="" draggable="false" style={{ animationTimingFunction: speech.timing }} />
            </span>
          </span>
        </span>
      </span>
      <span className="billy-bubble" aria-hidden="true">
        <strong><Words text={GREETING} startTimes={speech.words} /></strong>
        <span><Words text={status} startTimes={speech.words.slice(greetingWords)} /><span className="billy-next" style={wordDelay(speech.seconds)}>›</span></span>
      </span>
    </button>
  );
}
