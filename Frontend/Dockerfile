ARG NODE_VERSION=25.1.0
# Select the node image
FROM node:${NODE_VERSION}-alpine AS build_image

WORKDIR /app/vite-app

COPY package.json pnpm-lock.yaml ./

RUN npm install --global pnpm@10.33.4 && pnpm install --frozen-lockfile

# Copy source files into WORKDIR
COPY . .

# Explicitly indicate the port to be used
EXPOSE 5173

# Run the server
CMD ["pnpm", "run", "dev"]
