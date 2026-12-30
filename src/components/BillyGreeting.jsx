import { useEffect, useMemo, useState } from 'react';
import blinkImage from '../assets/mascot/billy-blink.webp';
import mouthsImage from '../assets/mascot/billy-mouths.webp';
import sitImage from '../assets/mascot/billy-sit.webp';
import usePageShown from '../hooks/usePageShown';
import { mouthTiming, planSpeech } from '../lib/speech';

const GREETING = "Hi, I'm Billy!";
const FIRST_WORD_SECONDS = 0.6;

const statusFor = (count) => count > 0
  ? `You have ${count} unpaid bill${count === 1 ? '' : 's'} still on the list.`
  : 'All your bills are paid. Nice work!';

const wordDelay = (seconds) => ({ animationDelay: `${(FIRST_WORD_SECONDS + seconds).toFixed(2)}s` });

function Words({ text, startTimes }) {
  return text.split(' ').map((word, index) => (
    <span key={index} className="billy-word" style={wordDelay(startTimes[index])}>{word}{' '}</span>
  ));
}

// Billy says hello once each time Home opens. spokenRef belongs to the page, so
// he does not start over when the month list is opened and closed.
export default function BillyGreeting({ active, compact = false, unpaidCount, spokenRef, onOpenBills }) {
  const shown = usePageShown(active);
  const [speaking, setSpeaking] = useState(() => !spokenRef.current);
  const status = statusFor(unpaidCount);
  const greetingWords = GREETING.split(' ').length;
  const speech = useMemo(() => {
    const plan = planSpeech(`${GREETING} ${status}`);
    return { ...plan, timing: mouthTiming(plan) };
  }, [status]);

  useEffect(() => {
    if (shown) return;
    spokenRef.current = false;
    setSpeaking(true);
  }, [shown, spokenRef]);

  const handleAnimationEnd = (event) => {
    if (!event.target.classList.contains('billy-next')) return;
    spokenRef.current = true;
    setSpeaking(false);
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
      className={`billy-greeting${shown ? ' is-open' : ''}${shown && speaking ? ' is-speaking' : ''}`}
      type="button"
      onClick={openBills}
      onAnimationEnd={handleAnimationEnd}
      aria-label={`${GREETING} ${status} Open Bills.`}
      style={{ '--speech': `${speech.seconds}s` }}
    >
      <span className="billy-speaker" aria-hidden="true">
        <span className="billy-nod">
          <img src={sitImage} alt="" draggable="false" />
          <img className="billy-eyes" src={blinkImage} alt="" draggable="false" />
          <span className="billy-mouth">
            <img src={mouthsImage} alt="" draggable="false" style={{ animationTimingFunction: speech.timing }} />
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
