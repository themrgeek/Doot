** FIXTURES **

    - Rename of Project from ChitChat to Doot
    - Your task is to re-architect this system such that it should be engineered proper to handle at-least 100 concurrent users.
    - You've to document each and every architectural decisions in-order to make it understandable by a junior software developer.
    - You've to write code in TypeScript only not vanilla JS. 
    - Layout should be in react+ts and existing layout design should be preserved.
    - New Authentication flow: SIGNUP: (username (unique), password (hashed using Argon2ID), confirm_password) ==(AFTER SIGNUP)==> Generation of WRK (Whisp Recovery Key (32 bit random key (use command: openssl rand -hex 32)) and creation of Doot Account).
    LOGIN: username(unique)+password ==matched_hash==> grant_jwt ==> confirm.
    FORGET PASSWORD: Just enter recovery key and recovery key hash will be matched with original hashed recovery key stored in Database.
    - Add rate-limiter.
    - Budget of this project is just $0 so use Vercel for both frontend and backend deployment and also make it run on local LAN network.
    - Add CI/CD checks.
    - Create code-navigation.md file in-order to navigate and understand code.
    - Use DRY, KISS, YAGNI and SOLID design principle.
    - Make code easy to understand even for a fresher developer.

    **NOTE: Don't run github commands, It's on me whether to push or not, your task is just to write code.** 
