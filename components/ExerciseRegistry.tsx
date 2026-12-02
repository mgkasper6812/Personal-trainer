"use client";
import { registerCustomExercises, type Exercise } from "@/lib/exercises";

/** Makes the family's custom exercises available to every client component before they render. */
export default function ExerciseRegistry({ list, children }: { list: Exercise[]; children: React.ReactNode }) {
  registerCustomExercises(list);
  return <>{children}</>;
}
