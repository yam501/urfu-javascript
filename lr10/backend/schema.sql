CREATE TABLE IF NOT EXISTS users (
    id serial PRIMARY KEY,
    email text NOT NULL UNIQUE,
    name text NOT NULL,
    phone text NOT NULL,
    password_hash text NOT NULL,
    confirmed boolean NOT NULL DEFAULT false
);

CREATE TABLE IF NOT EXISTS sessions (
    id serial PRIMARY KEY,
    user_id integer NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    access_hash text UNIQUE NOT NULL,
    refresh_hash text UNIQUE NOT NULL,
    access_until timestamptz NOT NULL,
    refresh_until timestamptz NOT NULL DEFAULT now() + interval '7 days'
);
