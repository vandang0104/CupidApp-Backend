import { Router } from "express";
import { authRouter } from "./modules/auth/auth.routes.js";
import { catalogRouter } from "./modules/catalog/catalog.routes.js";
import { discoverRouter } from "./modules/discover/discover.routes.js";
import { meRouter } from "./modules/profile/profile.routes.js";

// Router gốc cho mọi API, gắn ở /api/v1.
export const apiRouter = Router();

apiRouter.use("/auth", authRouter);
apiRouter.use("/me", meRouter);
apiRouter.use("/discover", discoverRouter);
apiRouter.use(catalogRouter); // /cities, /interests
