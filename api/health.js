import { handle } from "../server/routes.js";
export default (req, res) => handle("health", req, res);
