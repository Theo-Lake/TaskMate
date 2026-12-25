import request from "supertest";
import app from "../../src/app";
import { createUser, db, resetDatabase, taskBody } from "../helpers/db";

type User = Awaited<ReturnType<typeof createUser>>;
let publisher: User;
let worker: User;
let stranger: User;

beforeEach(async () => {
    await resetDatabase();
    [publisher, worker, stranger] = [await createUser(), await createUser(), await createUser()];
});
afterAll(() => db.$disconnect());

async function createTask(overrides = {}) {
    await request(app).post("/api/tasks").set("Authorization", publisher.bearer).send(taskBody(overrides)).expect(200);
    return db.task.findFirstOrThrow({ orderBy: { taskID: "desc" } });
}
const as = (user: User) => ({
    apply: (id: number) => request(app).post(`/api/tasks/${id}/apply`).set("Authorization", user.bearer),
    leave: (id: number) => request(app).delete(`/api/tasks/${id}/apply`).set("Authorization", user.bearer),
    accept: (id: number, who: User) =>
        request(app).put(`/api/tasks/${id}/accept/${who.userID}`).set("Authorization", user.bearer),
    reject: (id: number, who: User) =>
        request(app).put(`/api/tasks/${id}/reject/${who.userID}`).set("Authorization", user.bearer),
    status: (id: number, status: string) =>
        request(app).patch(`/api/tasks/${id}/status`).set("Authorization", user.bearer).send({ status }),
    edit: (id: number, body: object) =>
        request(app).patch(`/api/tasks/${id}`).set("Authorization", user.bearer).send(body),
    remove: (id: number) => request(app).delete(`/api/tasks/${id}`).set("Authorization", user.bearer),
});

describe("escrow payments", () => {
    it("holds the payment when a task is published", async () => {
        const task = await createTask({ payment: 25.5 });
        const payments = await db.transactions.findMany({ where: { taskID: task.taskID } });
        expect(payments).toHaveLength(1);
        expect(payments[0]).toMatchObject({
            transactionType: "ESCROW",
            status: "pending",
            payerID: publisher.userID,
            receiverID: 1,
        });
        expect(Number(payments[0].amount)).toBe(25.5);
    });

    it("releases the payment to the accepted worker when the task is completed", async () => {
        const task = await createTask({ payment: 40 });
        await as(worker).apply(task.taskID).expect(200);
        await as(publisher).accept(task.taskID, worker).expect(200);
        await as(publisher).status(task.taskID, "complete").expect(200);

        const [escrow, release] = await db.transactions.findMany({ orderBy: { transactionID: "asc" } });
        expect(escrow).toMatchObject({ transactionType: "ESCROW", status: "complete" });
        expect(release).toMatchObject({
            transactionType: "RELEASE",
            status: "complete",
            payerID: 1,
            receiverID: worker.userID,
        });
        expect(Number(release.amount)).toBe(40);
        const done = await db.task.findUniqueOrThrow({ where: { taskID: task.taskID } });
        expect(done.status).toBe("complete");
        expect(done.completedDate).not.toBeNull();
    });

    it("cancels the escrow when the task is cancelled", async () => {
        const task = await createTask();
        await as(publisher).status(task.taskID, "cancelled").expect(200);
        const payments = await db.transactions.findMany();
        expect(payments).toHaveLength(1);
        expect(payments[0].status).toBe("cancelled");
    });

    it("does not pay anyone when nobody was accepted", async () => {
        const task = await createTask();
        await as(publisher).status(task.taskID, "complete").expect(500);
        expect(await db.transactions.count({ where: { transactionType: "RELEASE" } })).toBe(0);
    });

    it("lists only the transactions of the signed-in user", async () => {
        await createTask();
        const mine = await request(app).get("/api/transaction/allByUserId").set("Authorization", publisher.bearer);
        const theirs = await request(app).get("/api/transaction/allByUserId").set("Authorization", stranger.bearer);
        expect(mine.body.transactions).toHaveLength(1);
        expect(theirs.body.transactions).toHaveLength(0);
    });

    it("finds a transaction by ID and requires a login", async () => {
        await createTask();
        const get = (id: number) => request(app).get(`/api/transaction/byTransactionId/${id}`);
        await get(1).expect(401);
        await get(1).set("Authorization", publisher.bearer).expect(200);
        await get(999).set("Authorization", publisher.bearer).expect(404);
    });
});

describe("applications", () => {
    it("opens a chat when an applicant is accepted", async () => {
        const task = await createTask();
        await as(worker).apply(task.taskID).expect(200);
        await as(publisher).accept(task.taskID, worker).expect(200);

        const assignment = await db.taskAssignment.findFirstOrThrow();
        expect(assignment).toMatchObject({ assigneeID: worker.userID, status: "accepted" });
        const chat = await db.conversation.findFirstOrThrow();
        expect(chat).toMatchObject({ taskCID: task.taskID, user1ID: publisher.userID, user2ID: worker.userID });
    });

    it("prevents applying twice or to your own task", async () => {
        const task = await createTask();
        await as(worker).apply(task.taskID).expect(200);
        await as(worker).apply(task.taskID).expect(500);
        await as(publisher).apply(task.taskID).expect(500);
        expect(await db.taskAssignment.count()).toBe(1);
    });

    it("cannot accept twice or accept someone who did not apply", async () => {
        const task = await createTask();
        await as(worker).apply(task.taskID).expect(200);
        await as(publisher).accept(task.taskID, worker).expect(200);
        await as(publisher).accept(task.taskID, worker).expect(500);
        await as(publisher).accept(task.taskID, stranger).expect(500);
        expect(await db.conversation.count()).toBe(1);
    });

    it("removes a rejected application", async () => {
        const task = await createTask();
        await as(worker).apply(task.taskID).expect(200);
        await as(publisher).reject(task.taskID, worker).expect(200);
        expect(await db.taskAssignment.count()).toBe(0);
    });

    it("removes the assignment and the chat when a worker leaves", async () => {
        const task = await createTask();
        await as(worker).apply(task.taskID).expect(200);
        await as(publisher).accept(task.taskID, worker).expect(200);
        await as(worker).leave(task.taskID).expect(200);
        expect(await db.taskAssignment.count()).toBe(0);
        expect(await db.conversation.count()).toBe(0);
    });
});

describe("permissions", () => {
    it("requires a login to publish", () => request(app).post("/api/tasks").send(taskBody()).expect(401));

    it("lets only the publisher manage a task", async () => {
        const task = await createTask();
        await as(worker).apply(task.taskID).expect(200);
        await as(stranger).accept(task.taskID, worker).expect(403);
        await as(stranger).reject(task.taskID, worker).expect(403);
        await as(stranger).status(task.taskID, "cancelled").expect(403);
        await as(stranger).edit(task.taskID, { payment: 1 }).expect(403);
        await as(stranger).remove(task.taskID).expect(403);
        const same = await db.task.findUniqueOrThrow({ where: { taskID: task.taskID } });
        expect(Number(same.payment)).toBe(25);
    });

    it("returns 404 for a task that does not exist", async () => {
        await as(publisher).accept(999, worker).expect(404);
        await as(publisher).reject(999, worker).expect(404);
        await as(publisher).status(999, "cancelled").expect(404);
        await as(publisher).edit(999, { payment: 1 }).expect(404);
        await as(publisher).remove(999).expect(404);
        await as(worker).leave(999).expect(404);
    });
});

describe("reading, editing and deleting", () => {
    it("lists tasks and applications", async () => {
        const task = await createTask();
        await as(worker).apply(task.taskID).expect(200);
        const get = async (path: string) => (await request(app).get(`/api/tasks${path}`).expect(200)).body;
        expect((await get("")).tasks).toHaveLength(1);
        expect((await get(`/byTaskId/${task.taskID}`)).tasks.name).toBe("Move a sofa");
        expect((await get(`/byUserId/${publisher.userID}`)).tasks).toHaveLength(1);
        expect((await get(`/byUserId/${worker.userID}`)).tasks).toHaveLength(0);
        expect((await get("/assignments")).taskAssignments).toHaveLength(1);
        expect((await get(`/assignments/byTaskId/${task.taskID}`)).taskAssignment).toHaveLength(1);
        expect((await get(`/assignments/byUserId/${worker.userID}`)).taskAssignment).toHaveLength(1);
    });

    it("changes only the fields that were sent", async () => {
        const task = await createTask();
        await as(publisher).edit(task.taskID, { name: "Move a table" }).expect(200);
        const edited = await db.task.findUniqueOrThrow({ where: { taskID: task.taskID } });
        expect(edited).toMatchObject({ name: "Move a table", description: task.description });
    });

    it("deletes a task", async () => {
        const task = await createTask();
        await as(publisher).remove(task.taskID).expect(200);
        expect(await db.task.count()).toBe(0);
    });
});
