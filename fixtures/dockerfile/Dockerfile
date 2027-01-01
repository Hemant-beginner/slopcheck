FROM node:20-bookworm AS build
RUN apt-get update && apt-get install -y curl git ca-certificates
RUN npm install express left-pad
WORKDIR /app
FROM python:3.12-slim
RUN pip install requests reqeusts
