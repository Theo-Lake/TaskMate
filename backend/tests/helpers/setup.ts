// No test may send a real email.
jest.mock("nodemailer", () => {
    const sendMail = jest.fn().mockResolvedValue(undefined);
    return { __esModule: true, default: { createTransport: () => ({ sendMail }), sendMail } };
});

beforeEach(() => {
    jest.spyOn(console, "log").mockImplementation(() => {});
    jest.spyOn(console, "error").mockImplementation(() => {});
});
