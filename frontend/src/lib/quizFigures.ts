import { createContext } from 'react';
import type { QuizDiagram } from './quizDiagram';

// Diagrams of the open quiz (id -> diagram data). QuizDetail provides them and the
// statement of each question shows its own, without passing props everywhere.
export const QuizFiguresContext = createContext<Record<string, QuizDiagram>>({});
