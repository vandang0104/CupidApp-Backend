import { Router } from "express";
import { adminRouter } from "./modules/admin/admin.routes.js";
import { authRouter } from "./modules/auth/auth.routes.js";
import { callsRouter } from "./modules/calls/calls.routes.js";
import { catalogRouter } from "./modules/catalog/catalog.routes.js";
import { chatRouter, conversationsRouter } from "./modules/chat/chat.routes.js";
import { discoverRouter } from "./modules/discover/discover.routes.js";
import { friendsRouter } from "./modules/friends/friends.routes.js";
import { blockRouter, matchRouter } from "./modules/match/match.routes.js";
import { devicesRouter, notificationsRouter } from "./modules/notifications/notifications.routes.js";
import { commentsRouter, feedRouter, postsRouter } from "./modules/posts/posts.routes.js";
import { meRouter } from "./modules/profile/profile.routes.js";
import { likesRouter, swipeRouter } from "./modules/swipe/swipe.routes.js";
import { usersRouter } from "./modules/users/users.routes.js";

// Router gốc cho mọi API, gắn ở /api/v1.
export const apiRouter = Router();

apiRouter.use("/auth", authRouter);
apiRouter.use("/me/devices", devicesRouter);
apiRouter.use("/me", meRouter);
apiRouter.use("/discover", discoverRouter);
apiRouter.use("/swipes", swipeRouter);
apiRouter.use("/likes", likesRouter);
apiRouter.use("/matches", matchRouter);
apiRouter.use("/blocks", blockRouter);
apiRouter.use("/users", usersRouter);
apiRouter.use("/conversations", conversationsRouter);
apiRouter.use("/chat", chatRouter);
apiRouter.use("/calls", callsRouter);
apiRouter.use("/notifications", notificationsRouter);
apiRouter.use("/friends", friendsRouter);
apiRouter.use("/posts", postsRouter);
apiRouter.use("/feed", feedRouter);
apiRouter.use("/comments", commentsRouter);
apiRouter.use("/admin", adminRouter);
apiRouter.use(catalogRouter); // /cities, /interests
