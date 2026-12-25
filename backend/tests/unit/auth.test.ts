import jwt from "jsonwebtoken";
import { auth } from "../../src/middleware/authentication/auth";

function call(header?: string) {
    const req: any = { headers: { authorization: header } };
    const res: any = { status: jest.fn().mockReturnThis(), json: jest.fn() };
    const next = jest.fn();
    auth.withAuth(req, res, next);
    return { req, res, next };
}

describe("passwords", () => {
    it("matches the right password and rejects a wrong one", async () => {
        const hash = await auth.hashPassword("Passw0rd!");
        expect(hash).not.toContain("Passw0rd!");
        expect(await auth.comparePassword("Passw0rd!", hash)).toBe(true);
        expect(await auth.comparePassword("passw0rd!", hash)).toBe(false);
    });
});

describe("withAuth", () => {
    it("accepts a valid access token and identifies the user", async () => {
        const { req, next } = call(`Bearer ${await auth.generateAccessToken(7)}`);
        expect(next).toHaveBeenCalledTimes(1);
        expect(req.user.userID).toBe(7);
    });

    it("rejects a request without a token", () => {
        const { res, next } = call();
        expect(res.status).toHaveBeenCalledWith(401);
        expect(next).not.toHaveBeenCalled();
    });

    it("rejects an expired token", () => {
        const expired = jwt.sign({ userID: 7 }, process.env.ACCESS_TOKEN_SECRET!, { expiresIn: -1 });
        const { res, next } = call(`Bearer ${expired}`);
        expect(res.status).toHaveBeenCalledWith(401);
        expect(next).not.toHaveBeenCalled();
    });

    it("does not accept a refresh token as an access token", async () => {
        const { res, next } = call(`Bearer ${await auth.generateRefreshToken(7)}`);
        expect(res.status).toHaveBeenCalledWith(401);
        expect(next).not.toHaveBeenCalled();
    });
});
