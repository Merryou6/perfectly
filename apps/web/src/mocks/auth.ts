import type {
  AuthSession, BrowserSessionInput, ChangePasswordInput, LoginInput, RegisterInput, UpdateProfileInput,
} from "@perfectly/contracts";
import { type MockAccount, type MockState } from "./fixtures";
import { hashMockPassword } from "./password-hash";
import { body, inputText, membershipOf, MockError, sessionAccount, type MockRoute } from "./router";
import { dispatchHook } from "./event-hooks";
import { characterCount, isStrongPassword, PASSWORD_HINT, PASSWORD_LIMIT } from "../utils/account";
import { avatarFileId } from "./files";

const expiresIn = 7200;

function issueSession(state: MockState, account: MockAccount, renewable = false): AuthSession {
  const token = `mock-${state.nextId++}`;
  state.sessions[token] = { userId: account.user.id, expiresAt: Date.now() + expiresIn * 1000, renewable };
  return { token, expiresIn, user: account.user, ...(renewable ? { sessionId: token } : {}) };
}

function validatePassword(value: string) {
  if (typeof value !== "string" || !isStrongPassword(value)) {
    throw new MockError(400, `密码需要 ${PASSWORD_HINT}`);
  }
}

export const authRoutes: MockRoute[] = [
  ["POST", /^\/auth\/login$/, async ({ state, request }) => {
    const { username, password, autoLogin } = body<LoginInput>(request);
    const name = inputText(username, 32, "用户名");
    if (typeof password !== "string" || characterCount(password) > PASSWORD_LIMIT) throw new MockError(400, "密码参数不合法");
    const passwordHash = await hashMockPassword(password);
    const account = state.accounts.find(({ user }) => user.username === name);
    if (!account || account.passwordHash !== passwordHash) throw new MockError(401, "用户名或密码错误");
    if (account.user.status !== "ACTIVE") throw new MockError(401, "账号当前不可用");
    request.signal?.throwIfAborted();
    for (const community of state.communities) {
      if (community.status === "NORMAL" && membershipOf(state, community.id, account.user.id)?.status === "APPROVED") {
        dispatchHook(state, community, "member.online", { user: account.user });
      }
    }
    return issueSession(state, account, autoLogin !== undefined);
  }],
  ["POST", /^\/auth\/register$/, async ({ state, request }) => {
    const { username, password, displayName, autoLogin } = body<RegisterInput>(request);
    const name = inputText(username, 32, "用户名");
    if (characterCount(name) < 3) throw new MockError(400, "用户名至少需要 3 个字符");
    validatePassword(password);
    const passwordHash = await hashMockPassword(password);
    if (state.accounts.some(({ user }) => user.username === name)) throw new MockError(409, "用户名已被占用");
    const nickname = displayName == null ? name : inputText(displayName, 32, "昵称") || name;
    const account: MockAccount = {
      passwordHash,
      user: {
        id: state.nextId++, username: name, displayName: nickname, role: "USER",
        status: "ACTIVE", avatarUrl: null, createdAt: new Date().toISOString(),
      },
    };
    state.accounts.push(account);
    return issueSession(state, account, autoLogin !== undefined);
  }],
  ["POST", /^\/auth\/refresh$/, ({ state, request }) => {
    const { sessionId } = body<BrowserSessionInput>(request);
    const session = state.sessions[sessionId];
    const account = session && state.accounts.find(({ user }) => user.id === session.userId);
    if (!session?.renewable || !account || account.user.status !== "ACTIVE") {
      throw new MockError(401, "登录状态已失效，请重新登录");
    }
    session.expiresAt = Date.now() + expiresIn * 1000;
    return { token: sessionId, sessionId, expiresIn, user: account.user };
  }],
  ["GET", /^\/auth\/me$/, (context) => sessionAccount(context).account.user],
  ["POST", /^\/auth\/logout$/, (context) => {
    const { sessionId } = body<Partial<BrowserSessionInput>>(context.request);
    if (!sessionId) delete context.state.sessions[sessionAccount(context).token];
    else if (context.state.sessions[sessionId]?.renewable) delete context.state.sessions[sessionId];
    return null;
  }],
  ["PATCH", /^\/users\/me$/, (context) => {
    const { user } = sessionAccount(context).account;
    const data = body<UpdateProfileInput>(context.request);
    if (Object.keys(data).some((key) => key !== "displayName" && key !== "avatarUrl" && key !== "avatarFileId")) {
      throw new MockError(400, "只能修改昵称和头像");
    }
    const { displayName, avatarUrl, avatarFileId: fileId } = data;
    if (displayName === undefined && avatarUrl === undefined && fileId === undefined) throw new MockError(400, "没有需要更新的资料");
    if (avatarUrl !== undefined && fileId !== undefined) throw new MockError(400, "请指定一种头像来源");
    const nickname = displayName === undefined ? user.displayName : inputText(displayName, 32, "昵称");
    if (!nickname) throw new MockError(400, "昵称不能为空");
    const avatar = avatarUrl === undefined || avatarUrl === null
      ? avatarUrl : inputText(avatarUrl, 255, "头像地址");
    const selectedFile = fileId != null ? avatarFileId(context.state, fileId, user.id) : fileId;
    user.displayName = nickname;
    if (selectedFile !== undefined) {
      user.avatarFileId = selectedFile;
      user.avatarUrl = null;
    } else if (avatar !== undefined) {
      if (user.avatarFileId !== undefined) user.avatarFileId = null;
      user.avatarUrl = avatar || null;
    }
    for (const post of context.state.posts) {
      if (post.author.id === user.id) {
        post.author = {
          id: user.id, username: user.username, displayName: user.displayName, avatarUrl: user.avatarUrl,
          ...(user.avatarFileId !== undefined ? { avatarFileId: user.avatarFileId } : {}),
        };
      }
    }
    return user;
  }],
  ["PATCH", /^\/users\/me\/password$/, async (context) => {
    const { state, request } = context;
    const { oldPassword, newPassword } = body<ChangePasswordInput>(request);
    validatePassword(newPassword);
    if (typeof oldPassword !== "string" || characterCount(oldPassword) > PASSWORD_LIMIT) {
      throw new MockError(400, "原密码参数不合法");
    }
    const [oldHash, newHash] = await Promise.all([hashMockPassword(oldPassword), hashMockPassword(newPassword)]);
    const { account, token } = sessionAccount(context);
    if (oldHash !== account.passwordHash) throw new MockError(400, "原密码不正确");
    if (newPassword === oldPassword) throw new MockError(400, "新密码不能与原密码相同");
    account.passwordHash = newHash;
    const renewable = state.sessions[token]?.renewable;
    for (const [token, session] of Object.entries(state.sessions)) {
      if (session.userId === account.user.id) delete state.sessions[token];
    }
    return issueSession(state, account, renewable);
  }],
];
