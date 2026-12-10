import { supabase } from './supabase-client.js?v=site-auth-2';

const form = document.getElementById('factory-login-form');
const errorElement = document.getElementById('factory-login-error');
const submitButton = form.querySelector('button[type="submit"]');

form.addEventListener('submit', async event => {
    event.preventDefault();
    errorElement.hidden = true;
    submitButton.disabled = true;
    submitButton.textContent = 'Проверяем доступ…';
    try {
        const { data, error } = await supabase.auth.signInWithPassword({
            email: document.getElementById('factory-email').value.trim(),
            password: document.getElementById('factory-password').value
        });
        if (error) throw new Error('Не удалось войти. Проверьте почту и пароль.');
        if (!data.session) throw new Error('Вход не подтверждён. Попробуйте ещё раз.');

        const response = await fetch('https://drdarsun-site-main.layero.app/api/production/jobs', {
            headers: { Authorization: `Bearer ${data.session.access_token}` },
            cache: 'no-store',
            signal: AbortSignal.timeout(8000)
        });
        const result = await response.json().catch(() => null);
        if (!response.ok) {
            await supabase.auth.signOut({ scope: 'local' });
            throw new Error(result?.error || 'Этому аккаунту не назначен доступ производства.');
        }
        window.location.replace('factory.html');
    } catch (error) {
        errorElement.textContent = error.message || 'Не удалось войти в панель производства.';
        errorElement.hidden = false;
    } finally {
        submitButton.disabled = false;
        submitButton.textContent = 'Войти в панель';
    }
});
