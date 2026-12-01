/**
 * Where the home screen takes a person. Pure, so every role is tested against
 * the real grant list (`home.test.ts`).
 */
import { HomeView } from '~/features/assignments/types'

interface HomeState {
  canReport: boolean
  canReadBoard: boolean
  hasProject: boolean
}

/**
 * With a project, whoever reports gets the report. Without one, whoever reads
 * the board goes there — their project is an admin's to give — and only who
 * has nothing else to see is asked «¿Cuál es tu obra?».
 */
export function homeFor({ canReport, canReadBoard, hasProject }: HomeState): HomeView {
  if (canReport && hasProject) return HomeView.REPORT
  if (canReadBoard) return HomeView.BOARD
  if (canReport) return HomeView.CHOOSE_PROJECT
  return HomeView.NOTHING
}
