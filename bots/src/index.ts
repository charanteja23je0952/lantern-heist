/**
 * Bot interface & implementations (camper, responder, rusher, decoyBluffer).
 * Bots MUST depend only on `View` from `viewFor()`, never `GameState`.
 */

import type { Action, View } from '@lantern-heist/engine';

export interface Bot {
  readonly id: string;
  chooseAction(view: View): Action;
}
