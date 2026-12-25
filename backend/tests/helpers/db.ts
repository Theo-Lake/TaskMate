import { db } from "../../src/db";
import { auth } from "../../src/middleware/authentication/auth";

export const PASSWORD = "Passw0rd!";
let counter = 0;

/** Empties every table. Refuses to run on anything that is not a test database. */
export async function resetDatabase() {
    const name = new URL(process.env.DATABASE_URL!).pathname.slice(1);
    if (!name.endsWith("_test")) {
        throw new Error(`Refusing to clear "${name}": the database name must end in _test`);
    }
    const tables = await db.$queryRaw<{ tablename: string }[]>`
        SELECT tablename FROM pg_tables
        WHERE schemaname = 'public' AND tablename <> '_prisma_migrations'`;
    const list = tables.map((t) => `"${t.tablename}"`).join(", ");
    await db.$executeRawUnsafe(`TRUNCATE ${list} RESTART IDENTITY CASCADE`);

    // Escrow payments are held by user 1, so the platform account is created first.
    await createUser({ username: "platform" });
}

export async function createUser(overrides: { username?: string; emailVerified?: boolean } = {}) {
    counter += 1;
    const username = overrides.username ?? `user${counter}`;
    const user = await db.user.create({
        data: {
            username,
            firstName: "Test",
            lastName: "User",
            universityID: 1000 + counter,
            email: `${username}@example.com`,
            password_hash: await auth.hashPassword(PASSWORD),
            occupation: "Student",
            emailVerified: overrides.emailVerified ?? true,
        },
    });
    return { ...user, bearer: `Bearer ${await auth.generateAccessToken(user.userID)}` };
}

const tomorrow = () => new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();

export const taskBody = (overrides = {}) => ({
    name: "Move a sofa",
    type: "moving",
    location: "Bowland College",
    payment: 25,
    peopleRequired: 1,
    dueDate: tomorrow(),
    description: "Help me carry a sofa up two floors.",
    ...overrides,
});

export const eventBody = (overrides = {}) => ({
    name: "Football match",
    type: "sport",
    location: "Sports Centre",
    peopleRequired: 10,
    dueDate: tomorrow(),
    description: "Friendly five-a-side match.",
    ...overrides,
});

export { db };
