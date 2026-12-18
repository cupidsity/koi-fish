// One camera for the browser and the still renderer: perspective, looking straight down,
// framed so the water surface (h = 0) fills the 480 x 320 screen exactly.
import { H } from './sim.js';
export const FOV = 40, D = (H / 2) / Math.tan(FOV / 2 * Math.PI / 180);
