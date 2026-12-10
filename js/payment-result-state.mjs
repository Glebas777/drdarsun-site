export function getPaymentResultAction(status, currentPage) {
    if (status === 'succeeded') {
        return currentPage === 'payment-success.html' ? 'show-success' : 'redirect-success';
    }
    if (status === 'canceled' || status === 'failed') {
        return currentPage === 'payment-fail.html' ? 'show-failure' : 'redirect-failure';
    }
    return 'show-pending';
}
