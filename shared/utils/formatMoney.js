// Display integer paise as INR. This is not a billing calculation.
export const formatMoney = (paise) => {
    if (!Number.isSafeInteger(paise)) {
        throw new TypeError("Amount must be an integer in paise");
    }

    return new Intl.NumberFormat("en-IN", {
        style: "currency",
        currency: "INR"
    }).format(paise / 100);
};
