import React, { useState, useEffect } from 'react';

const PHRASES = [
  "Learn Anything.",
  "Understand Everything.",
  "Logical Infinity."
];

export const TypingAnimation: React.FC = () => {
  const [text, setText] = useState('');
  const [phraseIndex, setPhraseIndex] = useState(0);
  const [isDeleting, setIsDeleting] = useState(false);

  useEffect(() => {
    const currentPhrase = PHRASES[phraseIndex];
    let timeout: NodeJS.Timeout;

    if (isDeleting) {
      if (text === '') {
        setIsDeleting(false);
        setPhraseIndex((prev) => (prev + 1) % PHRASES.length);
        timeout = setTimeout(() => {}, 500); // Pause before typing next
      } else {
        timeout = setTimeout(() => {
          setText(currentPhrase.substring(0, text.length - 1));
        }, 40); // 40ms erase
      }
    } else {
      if (text === currentPhrase) {
        timeout = setTimeout(() => {
          setIsDeleting(true);
        }, 2000); // 2s pause
      } else {
        timeout = setTimeout(() => {
          setText(currentPhrase.substring(0, text.length + 1));
        }, 80); // 80ms/char
      }
    }

    return () => clearTimeout(timeout);
  }, [text, isDeleting, phraseIndex]);

  return (
    <h1 className="text-4xl md:text-5xl font-semibold mb-4 min-h-[60px] flex items-center justify-center">
      {text}
      <span className="animate-pulse ml-1 text-[#7c6ff7]">|</span>
    </h1>
  );
};
